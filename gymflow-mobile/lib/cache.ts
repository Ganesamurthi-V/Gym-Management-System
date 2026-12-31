import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Stale-while-revalidate cache for the admin API.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 * Every screen used to call its loader from `useFocusEffect` and gate the first
 * paint behind a full-screen `ActivityIndicator`. Because each screen kept its
 * data in local `useState`, nothing survived a screen being popped and nothing
 * was shared between screens, so:
 *
 *   - pushing GymDetail always mounted fresh, so it always showed a spinner for
 *     the length of a round-trip — that is the 3-4s "transition"
 *   - switching tabs re-fetched even if the data was seconds old
 *   - a cold app start showed spinners everywhere, with nothing on disk
 *
 * Measured, the transport is not the problem: the admin API answers in ~85ms
 * warm (~490ms cold). The delay was the app choosing to wait for the network
 * before drawing anything.
 *
 * So reads are served from memory first, then from disk, and the network only
 * ever updates what is already on screen. A transition now paints with the data
 * it had a moment ago and quietly corrects itself, which is what makes a native
 * app feel instant.
 *
 * ── Deliberately not a library ──────────────────────────────────────────────
 * React Query would do this and more, but it is a dependency plus a provider in
 * an app whose entire data layer is seven `apiClient.get` calls. This file is
 * the ~10% of it that those seven calls need.
 */

type Entry<T> = {
  data: T;
  /** When the value was written, as epoch ms. */
  storedAt: number;
};

type Listener = () => void;

/** Live values, keyed by cache key. Survives screen unmounts; cleared on sign-out. */
const memory = new Map<string, Entry<unknown>>();

/**
 * In-flight requests, keyed the same way. A second caller for a key that is
 * already loading joins the existing promise instead of firing its own request —
 * this is what stops the focus fetch and the realtime hint from both hitting the
 * network on mount.
 */
const inflight = new Map<string, Promise<unknown>>();

/** Per-key subscribers, so every mounted screen sharing a key re-renders together. */
const listeners = new Map<string, Set<Listener>>();

/**
 * Optimistic changes, stacked per key on top of the server value in `memory`.
 *
 * `memory` only ever holds what the server said; a change the admin just made is a
 * function applied over it when it is read. So a background refresh that lands while a
 * save is still running cannot undo the change on screen, and rolling back is simply
 * dropping the function, without touching any other change still in flight.
 */
type Layer = {
  apply: (data: unknown) => unknown;
  /** `clock` value when the server accepted the change; null while the request runs. */
  settledAt: number | null;
};
const layers = new Map<string, Layer[]>();

/** `memory` with its layers applied. Kept so repeated reads return the same object. */
const views = new Map<string, Entry<unknown>>();

/** Orders fetch starts against saves finishing. A counter, so it cannot tie or go back. */
let clock = 0;

/** Bumped on sign-out, so a response still in flight cannot refill the cleared cache. */
let session = 0;

/** How to reload a key, supplied by the mounted screens that show it. */
const fetchers = new Map<string, Set<() => Promise<unknown>>>();

/** Last request per scope, so saves to the same record reach the server in tap order. */
const chains = new Map<string, Promise<unknown>>();

const DISK_PREFIX = 'gfcache:';

/** The disk read of each key, so it happens once and a second caller waits for the same one. */
const hydrated = new Map<string, Promise<boolean>>();

function emit(key: string) {
  views.delete(key);
  const subs = listeners.get(key);
  if (!subs) return;
  for (const fn of subs) fn();
}

export function subscribe(key: string, fn: Listener): () => void {
  let subs = listeners.get(key);
  if (!subs) {
    subs = new Set();
    listeners.set(key, subs);
  }
  subs.add(fn);
  return () => {
    subs!.delete(fn);
    if (subs!.size === 0) listeners.delete(key);
  };
}

export function registerFetcher(key: string, fn: () => Promise<unknown>): () => void {
  let set = fetchers.get(key);
  if (!set) {
    set = new Set();
    fetchers.set(key, set);
  }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0 && fetchers.get(key) === set) fetchers.delete(key);
  };
}

/** The value to draw: the server's, with any optimistic changes on top. */
export function peek<T>(key: string): Entry<T> | undefined {
  const base = memory.get(key);
  const stack = layers.get(key);
  if (!base || !stack) return base as Entry<T> | undefined;
  let view = views.get(key);
  if (!view) {
    view = { data: stack.reduce((data, layer) => layer.apply(data), base.data), storedAt: base.storedAt };
    views.set(key, view);
  }
  return view as Entry<T>;
}

export function write<T>(key: string, data: T) {
  const entry: Entry<T> = { data, storedAt: Date.now() };
  memory.set(key, entry);
  emit(key);
  // Fire-and-forget: a failed disk write costs a cold-start paint, never correctness.
  AsyncStorage.setItem(DISK_PREFIX + key, JSON.stringify(entry)).catch(() => {});
}

/**
 * Pull a key off disk into memory. Returns true if anything was adopted.
 *
 * A disk value never overwrites a newer in-memory one: hydration races the first
 * network response, and on a fast connection the response can land first.
 */
export function hydrate(key: string): Promise<boolean> {
  let read = hydrated.get(key);
  if (!read) {
    read = readDisk(key);
    hydrated.set(key, read);
  }
  return read;
}

async function readDisk(key: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(DISK_PREFIX + key);
    if (!raw) return false;
    const entry = JSON.parse(raw) as Entry<unknown>;
    if (!entry || typeof entry.storedAt !== 'number') return false;
    const current = memory.get(key);
    if (current && current.storedAt >= entry.storedAt) return false;
    memory.set(key, entry);
    emit(key);
    return true;
  } catch {
    return false;
  }
}

/**
 * Run `fetcher` for `key`, deduped against any request already in flight, and
 * store the result. Rejections propagate to the caller but leave the cached
 * value in place — a failed refresh must not blank a screen that already has
 * data on it.
 */
export function revalidate<T>(key: string, fetcher: () => Promise<T>, force = false): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing && !force) return existing;

  // `force` is pull-to-refresh: a request that started before the user pulled may
  // have read the server before the change they are looking for, so wait for it
  // to land and then fetch again instead of handing back its (possibly stale) result.
  const self: { promise?: Promise<T> } = {};
  self.promise = (async () => {
    try {
      if (existing) await existing.catch(() => {});
      const startedAt = ++clock;
      const startedIn = session;
      const data = await fetcher();
      if (startedIn !== session) return data;
      // This response was read after these changes were saved, so it already contains them.
      keepLayers(key, l => l.settledAt === null || l.settledAt > startedAt);
      write(key, data);
      return data;
    } finally {
      // Only clear our own slot; the request we waited on clears its own in its finally.
      if (inflight.get(key) === self.promise) inflight.delete(key);
    }
  })();

  inflight.set(key, self.promise);
  return self.promise;
}

function keepLayers(key: string, keep: (l: Layer) => boolean) {
  const rest = (layers.get(key) ?? []).filter(keep);
  if (rest.length) layers.set(key, rest);
  else layers.delete(key);
}

export type Patch = { key: string; apply: (data: unknown) => unknown };

/**
 * One cached value to change ahead of the server. Skipped while the key is not cached.
 *
 * `apply` can run more than once, and over a server value that already includes the change,
 * so it must give the same answer either way: set absolute values and look rows up by id,
 * never "one less than whatever is there".
 */
export function patch<T>(key: string, apply: (data: T) => T): Patch {
  return { key, apply: apply as Patch['apply'] };
}

/**
 * Show a change now and save it in the background.
 *
 * The patches are on screen before this returns. If `request` fails they are dropped, which
 * puts the previous state back, and the error is rethrown for the caller to report. Either
 * way the affected keys are then reloaded, because a timeout does not say whether the server
 * applied the change. Pass `scope` when the order of saves to one record matters.
 */
export async function optimistic<R>(patches: Patch[], request: () => Promise<R>, scope?: string): Promise<R> {
  const startedIn = session;
  const added = patches.map(({ key, apply }) => {
    const layer: Layer = { apply, settledAt: null };
    layers.set(key, [...(layers.get(key) ?? []), layer]);
    return { key, layer };
  });
  for (const { key } of added) emit(key);

  const previous = scope ? chains.get(scope) : undefined;
  const run = previous ? previous.catch(() => {}).then(request) : request();
  if (scope) chains.set(scope, run);

  try {
    const result = await run;
    for (const { layer } of added) layer.settledAt = ++clock;
    return result;
  } catch (e) {
    for (const { key, layer } of added) {
      keepLayers(key, l => l !== layer);
      emit(key);
    }
    throw e;
  } finally {
    if (scope && chains.get(scope) === run) chains.delete(scope);
    if (startedIn === session) for (const { key } of added) reload(key);
  }
}

/** Mark a key stale and refetch it if a screen is showing it. */
function reload(key: string) {
  // Several quick changes (swiping rows away) reload once, after the last one finishes.
  if (layers.get(key)?.some(l => l.settledAt === null)) return;
  const base = memory.get(key);
  if (base) memory.set(key, { ...base, storedAt: 0 });
  const [fetcher] = fetchers.get(key) ?? [];
  if (fetcher) revalidate(key, fetcher, true).catch(() => {});
}

export function isFresh(key: string, ttlMs: number): boolean {
  const entry = memory.get(key);
  return !!entry && Date.now() - entry.storedAt < ttlMs;
}

/** Drop one key, or everything when called with no argument (used on sign-out). */
export function invalidate(key?: string) {
  if (key) {
    memory.delete(key);
    hydrated.delete(key);
    emit(key);
    AsyncStorage.removeItem(DISK_PREFIX + key).catch(() => {});
    return;
  }
  const keys = [...memory.keys()];
  session += 1;
  memory.clear();
  layers.clear();
  inflight.clear();
  hydrated.clear();
  for (const k of keys) emit(k);
  AsyncStorage.getAllKeys()
    .then(all => AsyncStorage.removeMany(all.filter(k => k.startsWith(DISK_PREFIX))))
    .catch(() => {});
}

/** Cache keys, centralised so screens and mutations cannot disagree on spelling. */
export const CacheKeys = {
  dashboard: 'dashboard',
  gyms: 'gyms',
  gymDetail: (id: string) => `gym:${id}`,
  tickets: 'tickets',
  logs: 'logs',
  subscription: (id: string) => `subscription:${id}`,
  gymFeedback: (id: string) => `gym-feedback:${id}`,
  gymLogs: (id: string) => `gym-logs:${id}`,
  gymActivity: (id: string, kind: string) => `gym-activity:${id}:${kind}`,
  /** The last few app opens shown on the gym's own page, not a page of the full list. */
  gymRecentOpens: (id: string) => `gym-recent-opens:${id}`,
  announcement: 'announcement',
  notifications: 'notifications',
  emailThreads: (status: 'open' | 'archived') => `email:threads:${status}`,
  emailThread: (id: string) => `email:thread:${id}`,
  /** Text whose send failed, kept so it can be edited and sent again. */
  unsent: (what: string) => `unsent:${what}`,
  awsOverview: (range: string) => `aws:overview:${range}`,
  awsResource: (type: string, id: string, range: string) => `aws:resource:${type}:${id}:${range}`,
} as const;

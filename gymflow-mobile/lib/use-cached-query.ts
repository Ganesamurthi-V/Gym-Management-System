import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  hydrate, isFresh, peek, registerFetcher, revalidate, subscribe,
} from './cache';

type Options<T> = {
  /** Cache key. Screens sharing a key share the value and re-render together. */
  key: string;
  fetcher: () => Promise<T>;
  /**
   * How long a value counts as fresh. Inside this window a screen focus paints
   * from cache and skips the network entirely, which is what makes tab switching
   * free. Outside it, the cached value still paints immediately and the refresh
   * happens behind it.
   */
  ttlMs?: number;
  enabled?: boolean;
};

type Result<T> = {
  data: T | undefined;
  /** True only when there is nothing to draw yet. Never true once cached. */
  loading: boolean;
  /** A refresh is running behind data already on screen. For a subtle indicator. */
  validating: boolean;
  error: string | null;
  /** Explicit user-driven refresh (pull-to-refresh); always hits the network. */
  refresh: () => Promise<void>;
};

/**
 * The cached value for a key, re-read on every write or optimistic change to it, so a
 * change made on one screen updates every other without either knowing about the other.
 * Read during render, so the first frame (and the first one after `key` changes) already
 * has the right value.
 */
export function useCacheValue<T>(key: string): T | undefined {
  return useSyncExternalStore(
    useCallback(fn => subscribe(key, fn), [key]),
    () => peek<T>(key)?.data,
  );
}

/**
 * Cache-first data for a screen.
 *
 * The important difference from the previous `useFocusEffect(load)` pattern is
 * what happens on the *first* render of a pushed screen: this returns whatever
 * is cached synchronously, so the screen can paint real content in the same frame
 * the navigator animates it in. Only a genuine cache miss shows a loading state.
 */
export function useCachedQuery<T>({ key, fetcher, ttlMs = 30_000, enabled = true }: Options<T>): Result<T> {
  const data = useCacheValue<T>(key);
  const [validating, setValidating] = useState(false);
  // Remembers its key, so an error loading one key is not shown against the next.
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const error = failure?.key === key ? failure.message : null;

  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  // Lets an optimistic change reload this key once the server has answered.
  useEffect(() => {
    if (!enabled) return;
    return registerFetcher(key, () => fetcherRef.current());
  }, [key, enabled]);

  // Adopt any value left on disk by a previous app run. Only matters on cold
  // start; once memory has the key this is a no-op.
  useEffect(() => {
    if (!enabled) return;
    if (peek<T>(key)) return;
    hydrate(key);
  }, [key, enabled]);

  const run = useCallback(async (force: boolean) => {
    if (!enabled) return;
    if (!force && isFresh(key, ttlMs)) return;
    setValidating(true);
    try {
      await revalidate(key, () => fetcherRef.current(), force);
      setFailure(null);
    } catch (e: any) {
      // Keep whatever is displayed. A failed background refresh should surface as
      // a banner, not as a screen that empties itself.
      setFailure({ key, message: e?.message ?? 'Something went wrong' });
    } finally {
      setValidating(false);
    }
  }, [key, ttlMs, enabled]);

  // Revalidate on focus, subject to the TTL. Cheap when warm, correct when stale.
  useFocusEffect(useCallback(() => { run(false); }, [run]));

  const refresh = useCallback(() => run(true), [run]);

  return {
    data,
    /*
      Nothing to draw and nothing has failed yet, so a load is either running or
      about to. Deliberately not `data === undefined && validating`: `validating`
      is still false during the very first render (the focus effect has not run),
      which would report "not loading" for one frame and let the screen flash its
      empty state before the spinner.
    */
    loading: data === undefined && error === null,
    validating,
    error,
    refresh,
  };
}

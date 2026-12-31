import { useEffect } from 'react';
import { CacheKeys, hydrate, invalidate, peek, write } from './cache';
import { useCacheValue } from './use-cached-query';

/**
 * Text the admin wrote whose send or save failed.
 *
 * An entry stays on disk until its screen removes it: when it is sent again, or when the
 * admin throws it away. Putting it back in a form does not remove it, so closing the app
 * half way through editing loses nothing. It is removed as a send starts, not when it
 * succeeds: an app killed mid-send cannot tell whether the message went out, and offering
 * it again could send it to real owners twice.
 */
export type Unsent<T> = T & { id: string };

const NONE: never[] = [];

/** Every entry of one kind ('email', 'broadcast', ...), oldest first. */
export function useUnsent<T>(kind: string): Unsent<T>[] {
  const key = CacheKeys.unsent(kind);
  useEffect(() => { hydrate(key); }, [key]);
  return useCacheValue<Unsent<T>[]>(key) ?? NONE;
}

/**
 * Keeps an entry. One with the same id is replaced, so a kind with a natural id (a ticket,
 * a gym) holds one entry for each; without an id it is added as a new one.
 */
export async function keepUnsent<T extends object>(kind: string, entry: T & { id?: string }): Promise<void> {
  const key = CacheKeys.unsent(kind);
  // Entries left by an earlier run may not have been read yet, and a write replaces them.
  await hydrate(key);
  const kept: Unsent<T> = { ...entry, id: entry.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };
  const list = peek<Unsent<T>[]>(key)?.data ?? [];
  write(key, list.some(u => u.id === kept.id) ? list.map(u => (u.id === kept.id ? kept : u)) : [...list, kept]);
}

export function dropUnsent(kind: string, id: string) {
  const key = CacheKeys.unsent(kind);
  const list = peek<Unsent<object>[]>(key)?.data;
  if (!list?.some(u => u.id === id)) return;
  const rest = list.filter(u => u.id !== id);
  if (rest.length) write(key, rest);
  else invalidate(key);
}

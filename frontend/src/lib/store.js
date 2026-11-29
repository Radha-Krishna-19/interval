// A tiny "box with a value" that React components can watch. Used for cart, prefs, toasts.
import { useSyncExternalStore } from 'react';

export function createStore(initial) {
  let value = initial;
  const watchers = new Set();
  return {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? next(value) : next;
      watchers.forEach((w) => w());
    },
    watch(fn) {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
  };
}

export const useStore = (store) => useSyncExternalStore(store.watch, store.get);

/** localStorage can be blocked or full; the app must work anyway. */
export const disk = {
  read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* not saved: fine */
    }
  },
};

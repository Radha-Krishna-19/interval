// Choices that belong to this device: theme, sounds, favourites. (Diet and allergies belong to
// the person, so they live on the server.)
import { createStore, disk, useStore } from './store';

const START = {
  favourites: [],
  sound: false,
  three: true, // the walk-along counter and the brass token
};
export const prefs = createStore({ ...START, ...disk.read('iv_prefs', {}) });
export const usePrefs = () => useStore(prefs);

export function setPrefs(change) {
  prefs.set((p) => ({ ...p, ...change }));
  disk.write('iv_prefs', prefs.get());
}

export const themeNow = () =>
  document.documentElement.dataset.theme ??
  (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('iv_theme', theme); // plain text: theme.js reads it before React
  } catch {
    /* not saved: fine */
  }
}

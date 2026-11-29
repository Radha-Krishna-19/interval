import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';

// Last answer per address: going back shows it at once while a fresh copy loads.
const cache = new Map();
export const clearCache = () => cache.clear();

/** const { data, error, loading, reload, setData } = useLoad('/orders/mine') */
export function useLoad(path, { every } = {}) {
  const [state, setState] = useState({ path, data: cache.get(path), error: null });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!path) return;
    const turn = ++latest.current; // replies can arrive out of order: only the last one counts
    try {
      const data = await api(path);
      if (turn !== latest.current) return;
      cache.set(path, data);
      setState({ path, data, error: null });
    } catch (error) {
      if (turn === latest.current) setState((s) => ({ path, data: keep(s, path), error }));
    }
  }, [path]);

  useEffect(() => {
    reload();
    const turns = latest;
    return () => void turns.current++; // ignore replies after leaving this screen
  }, [reload]);

  useEffect(() => {
    const again = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    const timer = every && setInterval(again, every);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('online', again);
      clearInterval(timer);
    };
  }, [reload, every]);

  const setData = useCallback(
    (data) => {
      latest.current++;
      cache.set(path, data);
      setState({ path, data, error: null });
    },
    [path],
  );

  const data = keep(state, path);
  const error = state.path === path ? state.error : null;
  return { data, error, loading: !!path && !data && !error, reload, setData };
}

const keep = (state, path) => (state.path === path ? state.data : cache.get(path));

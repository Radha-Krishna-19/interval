// Live order updates. A message only says WHICH order changed; screens then ask the API.
import { useEffect, useRef } from 'react';
import { refresh } from './api';
import { createStore, useStore } from './store';

let socket = null;
let renewing = false;
const listeners = new Set();
const online = createStore(false);
export const useOnline = () => useStore(online);

/** The server hangs up when the 15-minute access token runs out: renew it, come back. */
async function renew() {
  if (renewing) return;
  renewing = true;
  try {
    await refresh();
    socket?.connect();
  } catch (e) {
    if (e.status !== 401) setTimeout(renew, 5000);
  } finally {
    renewing = false;
  }
}

let wanted = false;
async function connect() {
  if (wanted) return;
  wanted = true;
  // Downloaded only when somebody is signed in: visitors of the opening page don't need it.
  const { io } = await import('socket.io-client').catch(() => ({}));
  if (!io || !wanted) return void (wanted = false); // offline, or signed out meanwhile
  socket = io({ path: '/api/socket.io', transports: ['websocket'] });
  socket.on('connect', () => {
    online.set(true);
    tell(null); // we may have missed messages while away: everyone, check again
  });
  socket.on('disconnect', (reason) => {
    online.set(false);
    if (reason === 'io server disconnect') renew();
  });
  socket.on('connect_error', (e) => {
    online.set(false);
    if (e.message === 'UNAUTHENTICATED') renew();
  });
  socket.on('order_changed', tell);
}

const tell = (message) => listeners.forEach((fn) => fn(message));

export function disconnect() {
  wanted = false;
  socket?.disconnect();
  socket = null;
  online.set(false);
}

/** useLive((m) => ...): m = {order_id, canteen_id, status}, or null for "check everything". */
export function useLive(fn) {
  const latest = useRef(fn);
  useEffect(() => void (latest.current = fn));
  useEffect(() => {
    connect();
    const call = (m) => latest.current(m);
    listeners.add(call);
    return () => listeners.delete(call);
  }, []);
}

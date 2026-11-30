// One way to ask the price and one way to order, shared by the list and the 3D counter.
import { useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { EMPTY, cartStore, payloadOf, saveCart, withKey } from './cart';
import { clearCache } from './useLoad';

/** The server's price for this cart, asked again whenever the cart changes. */
export function useQuote(cart) {
  const [state, setState] = useState({ quote: null, error: null });
  const body = useMemo(() => JSON.stringify(payloadOf(cart)), [cart]);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const parts = JSON.parse(body).orders;
    if (!parts.length || parts.some((p) => !p.slot_start)) return setState({});
    const stop = new AbortController();
    const wait = setTimeout(() => {
      api('/orders/quote', { method: 'POST', body: { orders: parts }, signal: stop.signal })
        .then((quote) => setState({ quote, error: null }))
        .catch((error) => error.name !== 'AbortError' && setState({ quote: null, error }));
    }, 250);
    return () => {
      clearTimeout(wait);
      stop.abort(); // an answer about an older cart must not win
    };
  }, [body, again]);
  return { ...state, refresh: () => setAgain((n) => n + 1) };
}

/** Place the order for the cart as it is now. `total` is the price the person saw. */
export async function placeOrder(total) {
  const ready = withKey(cartStore.get());
  saveCart(ready); // the key is kept BEFORE sending, so a retry after a crash can't order twice
  let r;
  try {
    r = await api('/orders/checkout', {
      method: 'POST',
      body: { ...payloadOf(ready), expected_total: total },
      headers: { 'idempotency-key': ready.attempt.key },
    });
  } catch (e) {
    if (e.code === 'SLOT_UNAVAILABLE' || e.code === 'SLOT_FULL')
      saveCart({ ...cartStore.get(), slots: {} }); // choose again from fresh times
    throw e;
  }
  saveCart(EMPTY);
  clearCache();
  navigator.vibrate?.([15, 40, 30]);
  return r.orders;
}

export const setSlot = (id, start) => {
  const cart = cartStore.get();
  saveCart({ ...cart, slots: { ...cart.slots, [id]: start } });
};

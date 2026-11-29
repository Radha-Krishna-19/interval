// The cart: plain functions that take a cart and return a NEW cart, plus one store.
import { createStore, disk, useStore } from './store';

export const EMPTY = { lines: {}, slots: {}, notes: {}, attempt: null };
export const MAX_QTY = 10;
export const MAX_CANTEENS = 3;
export const MAX_LINES = 20;

const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

export const linesOf = (cart, canteenId) =>
  Object.values(cart.lines).filter((l) => l.canteen_id === canteenId);

export const canteensOf = (cart) => [
  ...new Set(Object.values(cart.lines).map((l) => l.canteen_id)),
];

export const countOf = (cart) => Object.values(cart.lines).reduce((n, l) => n + l.qty, 0);

/** For showing only. The server works out the real price again at checkout. */
export const totalOf = (cart) =>
  Object.values(cart.lines).reduce((sum, l) => sum + l.price * l.qty, 0);

/** Set how many of a dish. Returns { cart } or { refused: 'why' }. */
export function setQty(cart, item, qty) {
  if (qty > MAX_QTY) return { refused: `At most ${MAX_QTY} of one dish` };
  if (qty > (item.stock_left ?? Infinity)) return { refused: `Only ${item.stock_left} left today` };
  if (qty <= 0) {
    const lines = without(cart.lines, item.id);
    const left = Object.values(lines).some((l) => l.canteen_id === item.canteen_id);
    if (left) return { cart: { ...cart, lines } };
    return {
      cart: {
        ...cart,
        lines,
        slots: without(cart.slots, item.canteen_id),
        notes: without(cart.notes, item.canteen_id),
      },
    };
  }
  if (!cart.lines[item.id]) {
    const shops = canteensOf(cart);
    if (!shops.includes(item.canteen_id) && shops.length >= MAX_CANTEENS)
      return { refused: `One cart can hold food from ${MAX_CANTEENS} canteens` };
    if (linesOf(cart, item.canteen_id).length >= MAX_LINES)
      return { refused: 'That is too many different dishes for one order' };
  }
  const line = {
    id: item.id,
    canteen_id: item.canteen_id,
    name: item.name,
    category: item.category,
    price: item.price,
    stock_left: item.stock_left,
    food_type: item.food_type,
    qty,
  };
  return { cart: { ...cart, lines: { ...cart.lines, [item.id]: line } } };
}

/** What the server is sent: WHAT, HOW MANY and WHEN. Never a price. */
export function payloadOf(cart) {
  return {
    orders: canteensOf(cart)
      .sort()
      .map((id) => ({
        canteen_id: id,
        slot_start: cart.slots[id],
        note: cart.notes[id]?.trim() ?? '',
        items: linesOf(cart, id)
          .map((l) => ({ item_id: l.id, qty: l.qty }))
          .sort((a, b) => (a.item_id < b.item_id ? -1 : 1)),
      })),
  };
}

/** crypto.randomUUID is missing on plain http (a phone opening the laptop's address). */
const randomKey = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

/** Same cart = same key, so trying again after a lost reply can't order twice.
 *  Any change to the cart = new key, because it's a different order. */
export function withKey(cart, newKey = randomKey) {
  const print = JSON.stringify(payloadOf(cart));
  if (cart.attempt?.print === print) return cart;
  return { ...cart, attempt: { key: newKey(), print } };
}

// ---- the one cart of the signed-in person ----
export const cartStore = createStore(EMPTY);
let owner = null;

export function openCart(userId) {
  owner = userId; // each account has its own: phones and lab computers get shared
  cartStore.set(userId ? { ...EMPTY, ...disk.read(`iv_cart_${userId}`, EMPTY) } : EMPTY);
}

export function saveCart(cart) {
  cartStore.set(cart);
  if (owner) disk.write(`iv_cart_${owner}`, Object.keys(cart.lines).length ? cart : null);
}

export const useCart = () => useStore(cartStore);

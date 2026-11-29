import {
  EMPTY,
  canteensOf,
  countOf,
  openCart,
  payloadOf,
  saveCart,
  setQty,
  totalOf,
  withKey,
  cartStore,
} from './cart';

const dish = (id, canteen_id = 'a', more = {}) => ({
  id,
  canteen_id,
  name: id,
  category: 'x',
  price: 20,
  food_type: 'veg',
  stock_left: null,
  ...more,
});
const fill = (...dishes) => dishes.reduce((c, [d, n]) => setQty(c, d, n).cart, EMPTY);

test('adding, changing and removing', () => {
  let cart = fill([dish('dosa'), 2], [dish('tea'), 1]);
  expect([countOf(cart), totalOf(cart)]).toEqual([3, 60]);
  cart = setQty(cart, dish('dosa'), 0).cart;
  expect(Object.keys(cart.lines)).toEqual(['tea']);
});

test('never changes the old cart (React compares old and new)', () => {
  const cart = fill([dish('dosa'), 1]);
  const before = JSON.stringify(cart);
  setQty(cart, dish('dosa'), 5);
  setQty(cart, dish('dosa'), 0);
  expect(JSON.stringify(cart)).toBe(before);
});

test('limits: 10 of a dish, the stock left, 3 canteens, 20 dishes', () => {
  expect(setQty(EMPTY, dish('dosa'), 11).refused).toMatch('10');
  expect(setQty(EMPTY, dish('dosa', 'a', { stock_left: 2 }), 3).refused).toMatch('2 left');
  const three = fill([dish('1', 'a'), 1], [dish('2', 'b'), 1], [dish('3', 'c'), 1]);
  expect(setQty(three, dish('4', 'd'), 1).refused).toMatch('3 canteens');
  expect(setQty(three, dish('5', 'c'), 1).cart).toBeTruthy();
  const many = fill(...Array.from({ length: 20 }, (_, i) => [dish(`d${i}`), 1]));
  expect(setQty(many, dish('d20'), 1).refused).toBeTruthy();
});

test('removing the last dish of a canteen forgets its time and note', () => {
  let cart = {
    ...fill([dish('dosa'), 1], [dish('rice', 'b'), 1]),
    slots: { a: 't1', b: 't2' },
    notes: { a: 'hot' },
  };
  cart = setQty(cart, dish('dosa'), 0).cart;
  expect(cart.slots).toEqual({ b: 't2' });
  expect(cart.notes).toEqual({});
  expect(canteensOf(cart)).toEqual(['b']);
});

test('the server is never sent a price', () => {
  const text = JSON.stringify(payloadOf(fill([dish('dosa'), 1])));
  expect(text).not.toMatch(/price|total|name/);
});

test('same cart keeps its key; any change gets a new one', () => {
  let n = 0;
  const key = () => `key-${++n}`;
  const first = withKey(fill([dish('dosa'), 1]), key);
  expect(withKey(first, key).attempt.key).toBe('key-1'); // pressing "Place order" again
  const bigger = setQty(first, dish('dosa'), 2).cart;
  expect(withKey(bigger, key).attempt.key).toBe('key-2');
});

test('the order dishes were tapped in does not make a different cart', () => {
  const a = payloadOf(fill([dish('dosa'), 1], [dish('tea'), 1]));
  const b = payloadOf(fill([dish('tea'), 1], [dish('dosa'), 1]));
  expect(a).toEqual(b);
});

test('each account has its own cart on a shared computer', () => {
  openCart('one');
  saveCart(fill([dish('dosa'), 1]));
  openCart('two');
  expect(countOf(cartStore.get())).toBe(0);
  openCart('one');
  expect(countOf(cartStore.get())).toBe(1);
  openCart(null);
});

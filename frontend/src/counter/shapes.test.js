import { describe, expect, it } from 'vitest';
import { faceOf, fullness, piecesOf, shapeOf } from './shapes';

const dish = (over) => ({
  id: 'i',
  name: 'Idli',
  category: 'Breakfast',
  price: 20,
  was: null,
  food_type: 'veg',
  sold_out: false,
  stock_left: 50,
  daily_stock: 100,
  ...over,
});

describe('shapes', () => {
  it.each([
    ['Masala Dosa', 'roll'],
    ['Medu Vada', 'ring'],
    ['Sambar Rice', 'rice'],
    ['Sambar', 'pot'],
    ['Chicken Biryani', 'rice'],
    ['Paneer Butter Masala', 'pot'],
    ['Butter Naan with Curry', 'bread'],
    ['Filter Coffee', 'cup'],
    ['Buttermilk', 'glass'],
    ['Chilli Chicken', 'balls'],
    ['Fruit Salad', 'salad'],
  ])('%s looks like %s', (name, kind) => expect(shapeOf({ name }).kind).toBe(kind));

  it('a dish nobody knows is a covered pot, unless its category helps', () => {
    expect(shapeOf({ name: 'Chef special', category: 'Main Course' }).kind).toBe('covered');
    expect(shapeOf({ name: 'Blue Lagoon', category: 'Beverages' }).kind).toBe('glass');
  });
  it('steak is not tea, and price is not rice', () =>
    expect([shapeOf({ name: 'Steak' }).kind, shapeOf({ name: 'Half price plate' }).kind]).toEqual([
      'covered',
      'covered',
    ]));
  it('every kind with colours has a colour for any name', () => {
    for (const name of [
      'Plain rice',
      'Odd curry',
      'Odd upma',
      'Odd laddu',
      'Odd juice',
      'Odd salad',
    ])
      expect(shapeOf({ name }).colours.length).toBeGreaterThan(1);
  });
  it('counts pieces from the name, at most 3', () =>
    expect([piecesOf('Idli (2 pcs)'), piecesOf('Dosa'), piecesOf('Momo (8 pcs)')]).toEqual([
      2, 1, 3,
    ]));
});

describe('what the counter says', () => {
  it('the pan empties with the stock, and an unlimited dish stays full', () => {
    expect(fullness(dish())).toBe(0.5);
    expect(fullness(dish({ stock_left: null }))).toBe(1);
    expect(fullness(dish({ stock_left: 1 }))).toBe(0.12); // still visible
    expect(fullness(dish({ sold_out: true }))).toBe(0);
  });
  it('a lid for sold out, and a lid with the reason for an allergy', () => {
    expect(faceOf(dish({ sold_out: true }), [], true).state).toBe('out');
    expect(faceOf(dish(), ['dairy'], false)).toMatchObject({ state: 'no', note: 'has dairy' });
    expect(faceOf(dish({ food_type: 'non-veg' }), [], false)).toMatchObject({
      state: 'no',
      note: 'non-veg',
    });
  });
  it('a deal beats "few left" on the sign', () => {
    expect(faceOf(dish({ was: 45, stock_left: 3 }), [], true).note).toBe('was ₹45');
    expect(faceOf(dish({ stock_left: 3 }), [], true).note).toBe('3 left');
  });
});

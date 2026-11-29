import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { csvCell } from '../pages/Sales';
import { avoided, sections, suits } from '../lib/food';
import { Dish } from './Dish';
import { Token, Track } from './Token';
import { Wheel } from './Wheel';
import { Stepper, useAction } from './kit';

const order = (status, more) => ({
  id: 'o',
  token: 7,
  status,
  slot_start: '2026-12-01T05:30:00Z',
  history: [],
  ...more,
});

test('the pickup code appears only when ready, and only after a tap', async () => {
  const { rerender } = render(<Token order={order('PREPARING')} canteen="North" />);
  expect(screen.queryByRole('button')).toBe(null);
  rerender(<Token order={order('READY', { pickup_code: '481920' })} canteen="North" flip />);
  const ticket = screen.getByRole('button');
  expect(ticket).toHaveAccessibleName(/Tap for code/);
  expect(document.body.textContent).not.toMatch('481920');
  await userEvent.click(ticket);
  expect(ticket).toHaveAccessibleName(/4 8 1 9 2 0/);
  rerender(<Token order={order('COLLECTED')} canteen="North" />);
  expect(document.body.textContent).not.toMatch(/4.?8.?1.?9/);
});

test('the track marks where the order is', () => {
  render(<Track order={order('PREPARING')} />);
  expect(screen.getByText('Cooking').closest('li')).toHaveAttribute('aria-current', 'step');
});

test('the wheel works from the keyboard and says what is full', async () => {
  const slots = ['05:00', '05:10', '05:20'].map((t, i) => ({
    start: `2026-12-01T${t}:00Z`,
    left: i === 1 ? 0 : 5,
    available: i !== 1,
  }));
  const change = vi.fn();
  render(
    <Wheel
      slots={slots}
      value={slots[0].start}
      onChange={change}
      inside={new Set()}
      capacity={20}
      label="Time"
    />,
  );
  screen.getByRole('listbox').focus();
  await userEvent.keyboard('{ArrowDown}');
  expect(change).toHaveBeenCalledWith(slots[1].start);
  expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-disabled', 'true');
  await userEvent.keyboard('{End}');
  expect(change).toHaveBeenLastCalledWith(slots[2].start);
});

test('a second tap while the first is still running does nothing', async () => {
  let finish;
  const work = vi.fn(() => new Promise((ok) => (finish = ok)));
  const Pay = () => {
    const { run } = useAction(work);
    return <button onClick={run}>Pay</button>;
  };
  render(<Pay />);
  fireEvent.click(screen.getByText('Pay'));
  fireEvent.click(screen.getByText('Pay')); // before React could even disable the button
  expect(work).toHaveBeenCalledOnce();
  await act(async () => finish());
  fireEvent.click(screen.getByText('Pay'));
  expect(work).toHaveBeenCalledTimes(2);
});

test('the stepper stops at its limit', () => {
  render(<Stepper value={10} max={10} name="Dosa" onChange={() => {}} />);
  expect(screen.getByRole('button', { name: 'One more Dosa' })).toBeDisabled();
});

test('every dish gets a picture, always the same one', () => {
  for (const [name, category] of [
    ['Masala Dosa', ''],
    ['Something New', 'Snacks'],
    ['<b>', undefined],
    ['', ''],
  ]) {
    const a = render(<Dish name={name} category={category} />).container.innerHTML;
    const b = render(<Dish name={name} category={category} />).container.innerHTML;
    expect(a).toBe(b);
    expect(a).not.toMatch('NaN');
  }
});

test('food rules: allergens and diet', () => {
  const milk = { allergens: ['dairy'], food_type: 'veg' };
  const egg = { allergens: ['egg'], food_type: 'egg' };
  expect(suits(milk, { diet: 'all', avoid: ['dairy'] })).toBe(false);
  expect(avoided(milk, { avoid: ['dairy', 'nuts'] })).toEqual(['dairy']);
  expect([suits(egg, { diet: 'veg', avoid: [] }), suits(egg, { diet: 'egg', avoid: [] })]).toEqual([
    false,
    true,
  ]);
});

test('sold-out dishes go last and lonely sections are gathered', () => {
  const d = (id, category, sold_out = false) => ({ id, category, sold_out });
  const got = sections([d('a', 'Rice', true), d('b', 'Rice'), d('c', 'Tea')]);
  expect(got.map(([n, l]) => [n, l.map((i) => i.id)])).toEqual([
    ['Rice', ['b', 'a']],
    ['And also', ['c']],
  ]);
});

test('a dish name can never become an Excel formula', () => {
  expect(csvCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`);
  expect(csvCell('-1+1')).toBe(`"'-1+1"`);
  expect(csvCell('Dosa, crispy')).toBe('"Dosa, crispy"');
});

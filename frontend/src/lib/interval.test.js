import { nextBreak, opensNext, slotsInBreaks, suggestSlot } from './interval';
import { local, nice, span } from './time';

// Tuesday 1 Dec 2026, 10:00 in India = 04:30 UTC
const now = new Date('2026-12-01T04:30:00Z');
const at = (hm) => new Date(`2026-12-01T${hm}:00+05:30`).toISOString();
const slot = (hm, available = true) => ({ start: at(hm), available });
const TUE = { day: 1, start: '10:50', end: '11:10' };

test('local time is the college clock, not the phone clock', () => {
  expect(local(now)).toEqual({ day: 1, hm: '10:00', date: '2026-12-01' });
  expect(local('2026-12-01T19:00:00Z').day).toBe(2); // already Wednesday in India
  expect(local('2026-12-01T18:30:00Z').hm).toBe('00:00'); // midnight is 00, never 24
});

test('next break: later today, happening now, over, another day', () => {
  expect(nextBreak([TUE], now)).toMatchObject({ on: false, ahead: 0, wait: 50 });
  expect(nextBreak([TUE], new Date(at('11:00')))).toMatchObject({ on: true, left: 10 });
  expect(nextBreak([TUE], new Date(at('11:10')))).toMatchObject({ on: false, ahead: 7 });
  expect(
    nextBreak([TUE, { day: 2, start: '09:00', end: '09:20' }], new Date(at('12:00'))).ahead,
  ).toBe(1);
  expect(nextBreak([], now)).toBe(null);
});

test('suggests the first free time inside the break', () => {
  const slots = [slot('10:30'), slot('10:50', false), slot('11:00'), slot('11:10')];
  expect(suggestSlot(slots, [TUE], now)).toBe(at('11:00'));
  expect([...slotsInBreaks(slots, [TUE], now)]).toEqual([at('10:50'), at('11:00')]); // end not included
});

test('no break today, or it is full: the first free time', () => {
  const slots = [slot('10:20', false), slot('10:30')];
  expect(suggestSlot(slots, [{ ...TUE, day: 4 }], now)).toBe(at('10:30'));
  expect(suggestSlot([slot('10:50', false)], [TUE], now)).toBe(null);
});

test('when a closed canteen opens', () => {
  const c = {
    hours: [
      { day: 1, open: '12:00', close: '14:00' },
      { day: 2, open: '07:00', close: '09:00' },
    ],
    holidays: [],
  };
  expect(opensNext(c, now)).toBe('today at 12:00 pm');
  expect(opensNext(c, new Date(at('15:00')))).toBe('tomorrow at 7:00 am');
  expect(opensNext({ ...c, holidays: ['2026-12-01', '2026-12-02'] }, now)).toBe('Tue at 12:00 pm');
  expect(opensNext({ hours: [], holidays: [] }, now)).toBe(null);
});

test('friendly times', () => {
  expect([nice('00:05'), nice('12:30'), nice('23:59')]).toEqual([
    '12:05 am',
    '12:30 pm',
    '11:59 pm',
  ]);
  expect([span(5), span(60), span(130)]).toEqual(['5 min', '1 h', '2 h 10 min']);
});

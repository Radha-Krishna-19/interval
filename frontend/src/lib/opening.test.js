import { opensNext } from './opening';
import { local, nice, span } from './time';

// Tuesday 1 Dec 2026, 10:00 in India = 04:30 UTC
const now = new Date('2026-12-01T04:30:00Z');
const at = (hm) => new Date(`2026-12-01T${hm}:00+05:30`).toISOString();

test('local time is the college clock, not the phone clock', () => {
  expect(local(now)).toEqual({ day: 1, hm: '10:00', date: '2026-12-01' });
  expect(local('2026-12-01T19:00:00Z').day).toBe(2); // already Wednesday in India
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

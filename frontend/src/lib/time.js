// All times are shown in the ORGANISATION's time zone, wherever the phone thinks it is.
import { useEffect, useState } from 'react';

let zone = 'Asia/Kolkata';
export const setZone = (z) => (zone = z);

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const format = (options) => {
  const made = {}; // Intl formatters are slow to build, so keep one per zone
  return (date) =>
    (made[zone] ??= new Intl.DateTimeFormat('en-IN', { timeZone: zone, ...options })).format(
      new Date(date),
    );
};

export const clock = format({ hour: 'numeric', minute: '2-digit', hour12: true });
export const dateText = format({ day: 'numeric', month: 'short', weekday: 'short' });
const hour24 = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayName = format({ weekday: 'short' });
const parts = format({ year: 'numeric', month: '2-digit', day: '2-digit' });

/** "2026-12-01T05:20:00Z" -> { day: 1 (Tuesday), hm: "10:50", date: "2026-12-01" } */
export function local(date) {
  const [d, m, y] = parts(date).split('/');
  return { day: DAYS.indexOf(dayName(date).slice(0, 3)), hm: hour24(date), date: `${y}-${m}-${d}` };
}

export const toMinutes = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));

/** "10:50" -> "10:50 am" */
export function nice(hm) {
  const h = Number(hm.slice(0, 2));
  return `${h % 12 || 12}:${hm.slice(3, 5)} ${h < 12 ? 'am' : 'pm'}`;
}

export const minutesUntil = (iso, now) => Math.ceil((new Date(iso) - now) / 60_000);

/** 5 -> "5 min", 130 -> "2 h 10 min" */
export function span(min) {
  const m = Math.abs(Math.round(min));
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

/** The current time, updated every `ms`, for countdowns. */
export function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

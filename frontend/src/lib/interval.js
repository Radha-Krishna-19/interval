// The idea the app is named after: know the person's break, and fit the food into it.
import { DAYS, local, nice, toMinutes } from './time';

/** The break happening now, or the next one this week. null when none are saved. */
export function nextBreak(breaks, now) {
  const { day, hm } = local(now);
  let best = null;
  for (const b of breaks) {
    let ahead = (b.day - day + 7) % 7;
    if (ahead === 0 && b.end <= hm) ahead = 7; // already over today: next week
    const wait = ahead * 1440 + toMinutes(b.start) - toMinutes(hm);
    if (!best || wait < best.wait) best = { ...b, ahead, wait };
  }
  if (!best) return null;
  const on = best.ahead === 0 && best.start <= hm;
  return { ...best, on, left: on ? toMinutes(best.end) - toMinutes(hm) : null };
}

export function describeBreak(b) {
  const when = b.ahead === 0 ? 'Today' : b.ahead === 1 ? 'Tomorrow' : DAYS[b.day];
  return `${when}, ${nice(b.start)} to ${nice(b.end)}`;
}

const fits = (slot, b) => {
  const { hm } = local(slot.start);
  return hm >= b.start && hm < b.end;
};

/** Pickup times inside one of today's breaks. */
export function slotsInBreaks(slots, breaks, now) {
  const today = breaks.filter((b) => b.day === local(now).day);
  return new Set(slots.filter((s) => today.some((b) => fits(s, b))).map((s) => s.start));
}

/** The best pickup time: the first free one inside a break, else the first free one. */
export function suggestSlot(slots, breaks, now) {
  const inside = slotsInBreaks(slots, breaks, now);
  const free = slots.filter((s) => s.available);
  return (free.find((s) => inside.has(s.start)) ?? free[0])?.start ?? null;
}

/** When a closed canteen opens next: "today at 7:00 am", or null. */
export function opensNext(canteen, now) {
  const here = local(now);
  for (let ahead = 0; ahead < 8; ahead++) {
    const date = local(new Date(+now + ahead * 86_400_000)).date;
    if (canteen.holidays?.includes(date)) continue;
    const day = (here.day + ahead) % 7;
    const open = canteen.hours
      .filter((h) => h.day === day && (ahead > 0 || h.open > here.hm))
      .map((h) => h.open)
      .sort()[0];
    if (open) {
      const when = ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : DAYS[day];
      return `${when} at ${nice(open)}`;
    }
  }
  return null;
}

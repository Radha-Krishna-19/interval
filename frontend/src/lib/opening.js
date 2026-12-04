import { DAYS, local, nice } from './time';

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

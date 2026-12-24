/** Calendar days as "YYYY-MM-DD" text, so clock changes and time zones can't shift them. */
export type Day = string;

const DAY = 86_400_000;
const time = (day: Day) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

export const addDays = (day: Day, n: number) => toDay(time(day) + n * DAY);
export const daysBetween = (from: Day, to: Day) => Math.round((time(to) - time(from)) / DAY);
/** 1 is Monday, 7 is Sunday. */
export const weekday = (day: Day) => new Date(time(day)).getUTCDay() || 7;

/** Keeps the day of the month where it can: 31 January plus one month is 28 or 29 February. */
export function addMonths(day: Day, n: number): Day {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return toDay(Date.UTC(y, m - 1 + n, Math.min(d, last)));
}

export const todayIn = (timeZone: string, now = new Date()): Day =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

/** The most recent payday, today included. A money week runs from one payday to the day before the next. */
export const weekStart = (day: Day, payday: number) => addDays(day, -((weekday(day) - payday + 7) % 7));

/** How many paydays fall on or after `from` and before `to`. */
export function paydaysIn(from: Day, to: Day, payday: number) {
  const first = addDays(weekStart(addDays(from, -1), payday), 7);
  return first >= to ? 0 : Math.floor((daysBetween(first, to) - 1) / 7) + 1;
}

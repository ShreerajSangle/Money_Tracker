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

/** The first day of the week `day` is in, for weeks that begin on `startsOn`. */
export const weekStart = (day: Day, startsOn: number) => addDays(day, -((weekday(day) - startsOn + 7) % 7));
export const monthStart = (day: Day): Day => `${day.slice(0, 7)}-01`;
export const yearStart = (day: Day): Day => `${day.slice(0, 4)}-01-01`;

export const payCadences = ["weekly", "fortnightly", "four-weekly", "monthly", "irregular"] as const;
/** `anchor` is any one payday; the rest are counted from it. Irregular pay is planned a week at a time, from Mondays. */
export type PaySchedule = { cadence: (typeof payCadences)[number]; anchor: Day };
export const MONDAY: Day = "2026-01-05";
const DAYS = { weekly: 7, fortnightly: 14, "four-weekly": 28, irregular: 7 };

const paydayAt = ({ cadence, anchor }: PaySchedule, n: number) => (cadence === "monthly" ? addMonths(anchor, n) : addDays(anchor, n * DAYS[cadence]));
/** Which payday, counted from the anchor, is the latest one on or before `day`. */
function paydayIndex(s: PaySchedule, day: Day) {
  if (s.cadence !== "monthly") return Math.floor(daysBetween(s.anchor, day) / DAYS[s.cadence]);
  const [y, m] = day.split("-").map(Number), [ay, am] = s.anchor.split("-").map(Number);
  const n = (y - ay) * 12 + m - am;
  return paydayAt(s, n) > day ? n - 1 : n;
}
/** The first payday after `day`. */
export const paydayAfter = (day: Day, s: PaySchedule) => paydayAt(s, paydayIndex(s, day) + 1);
/** The paydays on or after `from` and before `to`. */
export function paydaysBetween(from: Day, to: Day, s: PaySchedule): Day[] {
  const first = paydayIndex(s, addDays(from, -1)) + 1, last = paydayIndex(s, addDays(to, -1));
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => paydayAt(s, first + i));
}
export const paydaysIn = (from: Day, to: Day, s: PaySchedule) => paydaysBetween(from, to, s).length;

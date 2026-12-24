import type { Day } from "./dates";

/** €45, €4.50, −€1,241.50. Cents appear only when there are any. */
export function euro(cents: number) {
  const whole = cents % 100 === 0;
  const text = new Intl.NumberFormat("en-IE", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100);
  return `${cents < 0 ? "−" : ""}€${text}`;
}
/** Whole euros for large figures. Rounds down, so it never promises more than there is. */
export const euroRound = (cents: number) => euro(Math.floor(cents / 100) * 100);

/** For filling in a form: 4.50, or 45. */
export const amountText = (cents: number) => (cents / 100).toFixed(cents % 100 ? 2 : 0);

const at = (day: Day) => new Date(`${day}T00:00:00Z`);
const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-IE", { ...options, timeZone: "UTC" });
  return (day: Day) => f.format(at(day));
};
export const shortDay = format({ day: "numeric", month: "short" });
export const longDay = format({ weekday: "long", day: "numeric", month: "long" });
export const monthYear = format({ month: "long", year: "numeric" });
export const monthName = format({ month: "long" });
export const weekdayName = format({ weekday: "long" });
export const weekdayShort = format({ weekday: "short" });

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

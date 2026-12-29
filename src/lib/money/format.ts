import type { Day } from "./dates";

/** To add one: list it here, in the settings check in the database, and draw its sign in dot-number.tsx. It must have two decimal places. */
export const currencies = {
  EUR: { sign: "€", name: "Euro", locale: "en-IE" },
  GBP: { sign: "£", name: "British pound", locale: "en-GB" },
  USD: { sign: "$", name: "US dollar", locale: "en-US" },
  CAD: { sign: "$", name: "Canadian dollar", locale: "en-CA" },
  AUD: { sign: "$", name: "Australian dollar", locale: "en-AU" },
  NZD: { sign: "$", name: "New Zealand dollar", locale: "en-NZ" },
  INR: { sign: "₹", name: "Indian rupee", locale: "en-IN" },
} as const;
export type Currency = keyof typeof currencies;
export const currencyCodes = Object.keys(currencies) as [Currency, ...Currency[]];
export type MoneyText = (cents: number) => string;

/** Writes amounts in one person's currency. Always passed along, never kept globally, since people share the server. */
export function moneyIn(currency: Currency): { money: MoneyText; moneyRound: MoneyText } {
  const { sign, locale } = currencies[currency];
  /** €45, €4.50, −€1,241.50. Cents appear only when there are any. */
  const money = (cents: number) => {
    const digits = cents % 100 === 0 ? 0 : 2;
    return `${cents < 0 ? "−" : ""}${sign}${new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100)}`;
  };
  /** Whole units for large figures. Rounds down, so it never promises more than there is. */
  return { money, moneyRound: (cents) => money(Math.floor(cents / 100) * 100) };
}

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
export const dayLabel = (day: Day, today: Day) => (day === today ? "Today" : shortDay(day));

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

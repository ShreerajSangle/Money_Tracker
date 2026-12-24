import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { colorNames, iconNames } from "@/components/icon-names";
import { addDays, daysBetween, paydaysBetween, type Day } from "./dates";
import type { Money } from "./load";
import { parseAmount } from "./parse";
import { scaleParts, shareOf, type Part } from "./plan";

/** What every form that records money shares: reading its fields, and saying how it went. */

/** `done` changes on every success, so a form knows to clear or close itself. */
export type MoneyState = { error?: string; done?: number; note?: string };
export type Action = (state: MoneyState, form: FormData) => Promise<MoneyState>;

export const id = z.uuid();
export const day = z.iso.date();
export const name = (max: number) => z.string().trim().min(1).max(max);
export const amount = z.string().transform((v, ctx) => parseAmount(v) ?? (ctx.addIssue("not an amount"), z.NEVER));
export const optionalAmount = z.string().transform((v, ctx) => (v.trim() === "" ? 0 : parseAmount(v) ?? (ctx.addIssue("not an amount"), z.NEVER)));
export const positive = amount.refine((n) => n > 0);
export const icon = z.enum(iconNames);
export const optionalId = z.union([z.literal("").transform(() => null), id]);
export const read = <T extends z.ZodType>(shape: T, form: FormData) => shape.safeParse(Object.fromEntries(form));

export const failed: MoneyState = { error: "That wasn’t saved. Try again in a moment." };
export function saved(error: { code?: string } | null, note?: string): MoneyState {
  if (error?.code === "23505") return { error: "That’s already recorded." };
  if (error) return failed;
  revalidatePath("/", "layout"); // every screen draws on the same figures
  return { done: Date.now(), note };
}

/** The first colour nobody is using yet, so neighbours look different. */
export const freshColor = (used: { color: string }[]) => colorNames.find((c) => !used.some((u) => u.color === c)) ?? colorNames[used.length % colorNames.length];

/** How a cost is split, from the "Share this cost" fields. The same for spending and for bills. */
export function readShare(form: FormData, cents: number) {
  if (!form.get("shared")) return { share: cents, whole: null, split: null, paidAll: false };
  if (form.get("paid") !== "me" && form.get("paid") !== "other") return { error: "Say who pays, so your bank balance stays right." };
  const paidAll = form.get("paid") === "me";
  if (form.get("how") === "own") {
    const share = positive.safeParse(String(form.get("share") ?? ""));
    if (!share.success || share.data >= cents) return { error: "Your share should be a number, and less than the full amount." };
    return { share: share.data, whole: cents, split: null, paidAll };
  }
  const people = z.coerce.number().int().min(2).max(50).safeParse(form.get("people"));
  if (form.get("how") !== "equal" || !people.success) return { error: "Say how it’s split, and between how many people counting you. It should be 2 or more." };
  const { share } = shareOf(cents, people.data);
  if (share === 0) return { error: "That’s too little to share between so many." };
  return { share, whole: cents, split: people.data, paidAll };
}

/** One payment split between budgets, typed as pieces of the full amount. Only a person's own share counts, so the pieces are scaled to it. */
export function readParts(form: FormData, cents: number, share: number, allowed: (category: string) => boolean): { parts: Part[] | null; error?: string } {
  if (!form.get("split")) return { parts: null };
  const amounts = form.getAll("part-amount").map((v) => parseAmount(String(v))), places = form.getAll("part-category").map(String);
  const parts = amounts.map((cents, i) => ({ category_id: places[i] || null, cents: cents ?? 0 }));
  if (parts.length < 2 || parts.length > 20 || parts.some((p) => p.cents <= 0 || (p.category_id && !allowed(p.category_id)))) return { parts: null, error: "Give each part a budget and an amount." };
  if (parts.reduce((n, p) => n + p.cents, 0) !== cents) return { parts: null, error: "The parts should add up to the full amount." };
  const mine = share === cents ? parts : scaleParts(parts, share);
  return mine.length < 2 ? { parts: null, error: "Your share is too small to split like this." } : { parts: mine };
}

/** Pay a few days early or late still answers for its payday, so the app doesn't ask about it again. */
export function paydayFor(m: Pick<Money, "pay" | "today">, on: Day, answered: { has: (day: Day) => boolean }): Day | null {
  const near = m.pay.cadence === "weekly" ? 3 : 7;
  if (m.pay.cadence === "irregular" || on < addDays(m.today, -55)) return null;
  return paydaysBetween(addDays(on, -near), addDays(on, near + 1), m.pay).filter((d) => !answered.has(d)).sort((a, b) => Math.abs(daysBetween(a, on)) - Math.abs(daysBetween(b, on)))[0] ?? null;
}

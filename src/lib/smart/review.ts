import "server-only";
import { cache } from "react";
import { addDays, type Day } from "@/lib/money/dates";
import { allRows, movementColumns, type Money, type Movement } from "@/lib/money/load";
import { checkDraft, type Known, type Warning } from "./checks";
import { draftColumns, type Draft } from "./entry";

export type Upload = { id: string; name: string; path: string | null; status: "waiting" | "reading" | "read" | "failed"; problem: string | null; tries: number; tried_at: string | null; created_at: string };
/** Changes when there is something new to show. Being picked up to be read isn't. */
export const markOf = (uploads: Upload[], asking: number) => [...uploads.map((u) => `${u.id} ${u.status === "failed"} ${u.problem ?? ""}`), asking].join("|");
export const uploadColumns = "id, name, path, status, problem, tries, tried_at, created_at";

/** Confirmed payments and people's own lists, for telling whether something looks wrong. `days` widens it to older dates. */
export const knownFor = cache(async (m: Money, from: Day | null = null): Promise<Known> => {
  const since = addDays(m.today, -70), older = from && from < since;
  const [early, taken] = await Promise.all([
    older ? allRows<Movement>((a, b) => m.db.from("transactions").select(movementColumns).gte("occurred_on", addDays(from, -4)).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)) : null,
    allRows<{ payment_id: string | null }>((a, b) => m.db.from("drafts").select("payment_id").eq("source", "statement").neq("status", "pending").order("id").range(a, b)),
  ]);
  const payments = early ?? m.recent, lent = new Map<string, number>();
  for (const t of payments) if (t.kind === "lent" && t.shared_id) lent.set(t.shared_id, -t.delta_cents);
  return {
    today: m.today, openedOn: m.openedOn, currency: m.settings.currency, money: m.money, payments, lent, fromStatement: new Set(taken.flatMap((t) => t.payment_id ?? [])),
    budgets: m.budgets, savings: m.savings, bills: m.bills, owed: m.owed,
  };
});

export type Reviewed = Draft & { warnings: Warning[] };

/** Everything waiting to be looked at, oldest upload first, with what is wrong with each. */
export const loadReview = cache(async (m: Money) => {
  const [pending, uploads] = await Promise.all([
    allRows<Draft>((a, b) => m.db.from("drafts").select(draftColumns).eq("status", "pending").order("created_at").order("id").range(a, b)),
    allRows<Upload>((a, b) => m.db.from("uploads").select(uploadColumns).neq("status", "read").order("created_at").order("id").range(a, b)),
  ]);
  const drafts = pending.filter((d) => d.source !== "typed"), first = drafts.flatMap((d) => d.entry.day ?? []).sort()[0] ?? null;
  const known = await knownFor(m, first);
  const reviewed: Reviewed[] = drafts.map((d) => ({ ...d, warnings: checkDraft(d, known, drafts) })).sort((a, b) => (b.entry.day ?? "9").localeCompare(a.entry.day ?? "9"));
  return {
    known, drafts: reviewed, uploads,
    /** Budgets suggested for payments typed in without one. */
    typed: new Map(pending.filter((d) => d.source === "typed" && d.payment_id && d.entry.category).map((d) => [d.payment_id!, d])),
    mark: markOf(uploads, pending.filter((d) => d.asking).length),
    working: uploads.some((u) => u.status !== "failed") || pending.some((d) => d.asking),
  };
});

/** How many entries are waiting for a yes. They count nowhere else. */
export const toReview = async (m: Money) => (await allRows<{ id: string }>((a, b) => m.db.from("drafts").select("id").eq("status", "pending").neq("source", "typed").order("id").range(a, b))).length;

"use server";

import { createHash, randomUUID } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { requireMember } from "@/lib/access";
import { env } from "@/lib/env";
import { shortDay } from "@/lib/money/format";
import { allRows, loadMoney, movementColumns, type Money, type Movement } from "@/lib/money/load";
import { shareOf } from "@/lib/money/plan";
import { day, failed, id, name, paydayFor, positive, read, readParts, readShare, saved, type Action, type MoneyState } from "@/lib/money/record";
import { deleteReceipt, storeReceipt, typeOf } from "@/lib/receipts";
import { prepare, settles } from "@/lib/smart/approve";
import { budgeted, draftColumns, isNew, kindNames, type Draft, type Entry } from "@/lib/smart/entry";
import { readWaiting } from "@/lib/smart/read";
import { loadReview } from "@/lib/smart/review";
import { offered } from "@/lib/smart/rules";
import { readStatement } from "@/lib/smart/statement";
import { adviser, canAsk, draftFrom } from "@/lib/smart/suggest";

const MAX_BYTES = 4 * 1024 * 1024, MAX_ROWS = 2000, CHUNK = 500;
const gone: MoneyState = { error: "This changed since you opened the page. Check it and try again." };
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Adding ----------------------------------------------------------------------

/** One file at a time, so a long list can't pass the size limit and one bad file doesn't stop the rest. */
export async function addFile(form: FormData): Promise<MoneyState> {
  const m = await loadMoney("/spending"), file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file first." };
  if (file.size > MAX_BYTES) return { error: "It’s over 4 MB. Try a smaller one, or fewer months." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!typeOf(bytes)) return addStatement(m, bytes);
  if (!m.settings.smart_since) return { error: "Turn on Smart entry in Account to have photos and PDFs read." };
  if (!env.groqKey) return { error: "Photos can’t be read on this site yet. Statements still work." };

  const hash = createHash("sha256").update(bytes).digest("hex");
  const { data: before } = await m.db.from("uploads").select("id, path").eq("hash", hash).maybeSingle();
  if (before) {
    const { data: used, error } = await m.db.from("drafts").select("status, payment_id").eq("upload_id", before.id);
    if (error) return failed;
    if (before.path || used.some((d) => d.status === "pending" || d.payment_id)) return { error: "You’ve already added this one." };
    // Everything it made was discarded or deleted, so it may be added afresh.
    const cleared = await m.db.from("drafts").delete().eq("upload_id", before.id);
    if (cleared.error || (await m.db.from("uploads").delete().eq("id", before.id)).error) return failed;
  }
  const stored = await storeReceipt(m.db, m.member.user_id, new File([bytes], "receipt"));
  if (stored.error) return { error: stored.error };
  const { error } = await m.db.from("uploads").insert({ name: file.name.slice(0, 200) || "Photo", path: stored.path, hash });
  if (error) { await deleteReceipt(m.db, stored.path); return error.code === "23505" ? { error: "You’ve already added this one." } : failed; }
  after(() => readWaiting(m));
  return saved(null, "Added. It’s being read.");
}

async function addStatement(m: Money, bytes: Uint8Array): Promise<MoneyState> {
  const statement = readStatement(bytes, m.today);
  if (!statement) return { error: "This can’t be read. Add a photo, a PDF, or a bank statement saved as Excel or CSV." };
  if (statement === "too big") return { error: "That’s more than 5,000 rows. Export fewer months at a time." };
  const old = statement.rows.filter((r) => r.seen.day && r.seen.day < m.openedOn), inside = statement.rows.filter((r) => !old.includes(r));
  const have = new Set((await allRows<{ ref: string }>((a, b) => m.db.from("drafts").select("ref").eq("source", "statement").order("id").range(a, b))).map((d) => d.ref));
  const fresh = inside.filter((r) => !have.has(r.ref));
  if (fresh.length > MAX_ROWS) return { error: `That’s ${fresh.length.toLocaleString("en")} new payments. Export fewer months at a time.` };
  const advice = await adviser(m), rows = fresh.map((r) => draftFrom(m, advice, r.seen, { source: "statement", ref: r.ref }));
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await m.db.from("drafts").insert(rows.slice(i, i + CHUNK));
    // Adding the same file again picks up exactly where this stopped.
    if (error) return { ...saved(null), error: i ? `Only the first ${i} were added. Add the file again for the rest.` : failed.error };
  }
  if (rows.some((r) => r.asking)) after(() => readWaiting(m));
  const first = fresh.flatMap((r) => r.seen.day ?? []).sort()[0], fixed = m.recent.find((t) => t.kind === "adjustment" && !t.to_savings_id && first && t.occurred_on >= first);
  const left = [
    inside.length - fresh.length && `${inside.length - fresh.length} already here`, old.length && `${old.length} from before ${shortDay(m.openedOn)}, which your opening balance covers`,
    statement.notFinished && `${statement.notFinished} pending or reversed`, statement.otherAccounts && `${statement.otherAccounts} from other accounts`,
  ].filter(Boolean);
  return saved(null, `${rows.length ? `${count(rows.length, "payment")} to review.` : "Nothing new in this file."}${left.length ? ` Left out: ${left.join(", ")}.` : ""}${fixed && rows.length ? ` You corrected your balance on ${shortDay(fixed.occurred_on)}, so compare it with your bank after approving these.` : ""}`);
}

/** Called while the page is open and something is still being read, in case the reading stopped. */
export async function carryOn() {
  const m = await loadMoney("/spending");
  if (canAsk(m)) after(() => readWaiting(m));
}

export const retryUpload: Action = async (_, form) => {
  const m = await loadMoney("/spending"), input = read(z.object({ id }), form);
  if (!input.success) return failed;
  const { error } = await m.db.from("uploads").update({ status: "waiting", problem: null, tries: 0 }).eq("id", input.data.id).eq("status", "failed");
  if (!error && canAsk(m)) after(() => readWaiting(m));
  return saved(error);
};

export const removeUpload: Action = async (_, form) => {
  const { db } = await requireMember("/spending"), input = read(z.object({ id }), form);
  if (!input.success) return failed;
  // Not while it's being read, and never one that already became a payment.
  const { data, error } = await db.from("uploads").delete().eq("id", input.data.id).in("status", ["waiting", "failed"]).select("path");
  if (error) return failed;
  await deleteReceipt(db, data[0]?.path);
  return saved(null);
};

// Reviewing -------------------------------------------------------------------

const pending = async (db: Money["db"], draft: unknown): Promise<Draft | null> => {
  const which = id.safeParse(draft);
  return which.success ? (await db.from("drafts").select(draftColumns).eq("id", which.data).eq("status", "pending").maybeSingle()).data as Draft | null : null;
};
/** Saves only while it is still waiting, so an old tab can't change something already approved. */
async function change(db: Money["db"], draft: Draft, to: { entry?: Entry; dismissed?: string[]; upload_id?: string | null }): Promise<MoneyState> {
  const { data, error } = await db.from("drafts").update({ asking: false, ...to }).eq("id", draft.id).eq("status", "pending").select("id");
  return error ? failed : data.length ? saved(null) : gone;
}

/** Deletes a photo once nothing waiting needs it and no payment kept it. */
async function tidy(db: Money["db"], uploads: (string | null)[]) {
  for (const upload of new Set(uploads.filter((u) => u !== null))) {
    const [{ data: file }, { data: waiting, error }] = await Promise.all([
      db.from("uploads").select("path").eq("id", upload).maybeSingle(),
      db.from("drafts").select("id").eq("upload_id", upload).eq("status", "pending"),
    ]);
    if (error || !file?.path || waiting.length) continue;
    const { data: kept, error: unsure } = await db.from("transactions").select("id").eq("receipt_path", file.path);
    if (unsure) continue;
    if (!kept.length) await deleteReceipt(db, file.path);
    await db.from("uploads").update({ path: null }).eq("id", upload);
  }
}

/** A photo goes with its payment when that is the only payment in it. */
async function receiptsFor(db: Money["db"], drafts: Draft[]): Promise<Map<string, string>> {
  const ids = [...new Set(drafts.flatMap((d) => d.upload_id ?? []))], paths = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const some = ids.slice(i, i + 100);
    const [files, users] = await Promise.all([
      db.from("uploads").select("id, path").in("id", some),
      allRows<{ upload_id: string }>((a, b) => db.from("drafts").select("upload_id").in("upload_id", some).neq("status", "dismissed").order("id").range(a, b)),
    ]);
    if (files.error) throw new Error("Could not load your files");
    for (const f of files.data) if (f.path && users.filter((u) => u.upload_id === f.id).length === 1) paths.set(f.id, f.path);
  }
  return paths;
}

/** What the person typed takes the place of what was read. */
export const saveDraft: Action = async (_, form) => {
  const m = await loadMoney("/spending"), draft = await pending(m.db, form.get("id"));
  if (!draft) return gone;
  const input = read(z.object({ kind: z.enum(kindNames), label: name(120), amount: positive, day }), form);
  if (!input.success) return { error: form.get("kind") ? "Check the name, amount and day." : "Choose what this was." };
  const { kind, label, amount: cents, day: on } = input.data, choice = (field: string) => String(form.get(field) ?? "") || null;
  const places = offered(m.budgets), allowed = (c: string) => places.some((p) => p.id === c), category = choice("category");
  if (category && !allowed(category)) return { error: "Choose a budget from the list." };
  const shares = kind === "spending" || kind === "bill" || kind === "unpaid", split = shares ? readShare(form, cents) : null;
  if (split?.error !== undefined) return { error: split.error };
  const pieces = kind === "spending" ? readParts(form, cents, cents, allowed) : null;
  if (pieces?.error) return { error: pieces.error };
  const cadence = z.enum(["weekly", "monthly", "yearly", "once"]).safeParse(form.get("cadence"));
  const entry: Entry = {
    kind, label, cents, day: on, currency: m.settings.currency, items: draft.entry.items,
    // A bank says for certain which way money went. For a photo, the person does.
    out: draft.source === "statement" && draft.seen.out !== null ? draft.seen.out : kind === "transfer" ? form.get("way") !== "in" : shares,
    category: budgeted(kind) && !pieces?.parts ? category : null, parts: pieces?.parts?.map((p) => ({ category: p.category_id, cents: p.cents })) ?? null,
    share: split?.whole ? { people: split.split, cents: split.share, paidAll: split.paidAll } : null,
    bill: kind === "bill" ? choice("bill") : kind === "unpaid" ? draft.entry.bill : null, shared: kind === "repaid" ? choice("shared_cost") : null, account: kind === "transfer" ? choice("account") : null,
    cadence: kind === "unpaid" && cadence.success ? cadence.data : null,
  };
  // Pressing Save on a date or a split is the same as saying it's right.
  return change(m.db, draft, { entry, dismissed: [...new Set([...draft.dismissed.filter((c) => c !== "unusual"), "day", ...(entry.parts ? ["split"] : [])])] });
};

/** The button beside a warning. It changes only the draft. */
export const fixDraft: Action = async (_, form) => {
  const m = await loadMoney("/spending"), draft = await pending(m.db, form.get("id")), target = String(form.get("target") ?? "");
  if (!draft) return gone;
  const e = draft.entry, bare = { ...e, category: null, parts: null, share: null, bill: null, shared: null, account: null };
  switch (form.get("do")) {
    case "bill": {
      const bill = m.bills.find((b) => b.id === target);
      if (!bill) return gone;
      if (e.kind === "unpaid") return change(m.db, draft, { entry: { ...e, bill: bill.id } });
      // Shared the same way as the bill itself. An uneven share only fits when the amount hasn't changed.
      const share = !bill.paysAll || !e.cents ? null : bill.people ? { people: bill.people, cents: shareOf(e.cents, bill.people).share, paidAll: true } : e.cents === bill.totalCents ? { people: null, cents: bill.shareCents, paidAll: true } : null;
      return change(m.db, draft, { entry: { ...bare, kind: "bill", bill: bill.id, share } });
    }
    case "transfer": return m.savings.some((s) => s.id === target) ? change(m.db, draft, { entry: { ...bare, kind: "transfer", account: target } }) : gone;
    case "repaid": return m.owed.some((o) => o.shared_id === target) ? change(m.db, draft, { entry: { ...bare, kind: "repaid", shared: target } }) : gone;
    case "refund": return change(m.db, draft, { entry: { ...bare, kind: "refund", category: e.category } });
    case "one-budget": return change(m.db, draft, { entry: { ...e, parts: null, category: e.category ?? e.parts?.[0]?.category ?? null } });
    case "discard": return discard(m.db, draft);
    default: return failed;
  }
};

async function discard(db: Money["db"], draft: Draft): Promise<MoneyState> {
  const { data, error } = await db.from("drafts").update({ status: "dismissed", decided_at: new Date().toISOString(), asking: false }).eq("id", draft.id).eq("status", "pending").select("id");
  if (error) return failed;
  if (!data.length) return gone;
  await tidy(db, [draft.upload_id]);
  return saved(null);
}

/** One answer for several entries. Each is checked again here, so only those the question is really about change. */
export const fixMany: Action = async (_, form) => {
  const m = await loadMoney("/spending"), asked = z.array(id).min(1).max(500).safeParse(form.getAll("draft")), what = form.get("do"), on = day.safeParse(form.get("day"));
  if (!asked.success) return failed;
  const open = (await loadReview(m)).drafts.filter((d) => asked.data.includes(d.id) && d.entry.kind !== "unpaid" && d.warnings.some((w) => w.code === "day"));
  if (what === "old") {
    const old = open.filter((d) => d.entry.day && d.entry.day < m.openedOn);
    const { error } = await m.db.from("drafts").update({ status: "dismissed", decided_at: new Date().toISOString(), asking: false }).in("id", old.map((d) => d.id)).eq("status", "pending");
    if (!error) await tidy(m.db, old.map((d) => d.upload_id));
    return saved(error);
  }
  if (what === "day" && (!on.success || on.data > m.today || on.data < m.openedOn)) return { error: `Choose a day from ${shortDay(m.openedOn)} to today.` };
  const these = open.filter((d) => (what === "day" ? !d.entry.day : what === "said" && !!d.entry.day && d.seen.doubts.includes("said")));
  const done = await Promise.all(these.map((d) => change(m.db, d, { entry: what === "day" ? { ...d.entry, day: on.data! } : d.entry, dismissed: [...new Set([...d.dismissed, "day"])] })));
  return done.find((d) => d.error) ?? (done.length ? saved(null) : gone);
};

export const dismissWarning: Action = async (_, form) => {
  const { db } = await requireMember("/spending"), draft = await pending(db, form.get("id")), code = z.string().min(1).max(80).safeParse(form.get("code"));
  return draft && code.success ? change(db, draft, { dismissed: [...new Set([...draft.dismissed, code.data])] }) : gone;
};

/** Approves the drafts listed on the page, and only those that are still ready when checked again here. */
export const approve: Action = async (_, form) => {
  const m = await loadMoney("/spending"), asked = z.array(id).min(1).max(100).safeParse(form.getAll("draft"));
  if (!asked.success) return failed;
  const all = (await loadReview(m)).drafts.filter((d) => asked.data.includes(d.id)), ready = all.filter((d) => d.warnings.length === 0);
  if (ready.length === 0) return gone;
  const answered = new Set(m.answered), receipts = await receiptsFor(m.db, ready);
  const { entries, budgets, refused } = prepare(ready, {
    budgets: m.budgets, bills: m.bills, owed: m.owed, accountName: m.accountName,
    paydayFor: (on) => { const payday = paydayFor(m, on, answered); if (payday) answered.add(payday); return payday; },
  }, (d) => receipts.get(d.upload_id ?? "") ?? null, randomUUID);
  if (entries.length === 0) return { error: refused.length ? "That’s more than is still owed on the shared cost." : gone.error };
  const { error } = await m.db.rpc("record_drafts", { new_budgets: budgets, entries });
  if (error) return error.code === "P0002" ? gone : failed;
  await tidy(m.db, ready.map((d) => d.upload_id));
  const left = all.length - entries.length;
  return saved(null, `${count(entries.length, "entry", "entries")} added.${left ? ` ${count(left, "entry needs", "entries need")} another look.` : ""}`);
};

/** The same payment twice: keep the recorded one as it is, and give it the receipt and items it didn't have. */
export const linkDraft: Action = async (_, form) => {
  const m = await loadMoney("/spending"), draft = await pending(m.db, form.get("id")), target = id.safeParse(form.get("target"));
  if (!draft || !target.success) return gone;
  const payment = (await m.db.from("transactions").select(movementColumns).eq("id", target.data).maybeSingle()).data as Movement | null;
  if (!payment) return gone;
  const takesReceipt = ["spending", "refund", "bill", "income"].includes(payment.kind) && !payment.receipt_path;
  const receipt = takesReceipt ? (await receiptsFor(m.db, [draft])).get(draft.upload_id ?? "") ?? null : null;
  const { error } = await m.db.rpc("link_draft", { draft: draft.id, payment: payment.id, receipt, lines: draft.entry.items, pieces: null });
  if (error) return error.code === "P0002" ? gone : failed;
  await tidy(m.db, [draft.upload_id]);
  return saved(null, `Linked to ${payment.label}. Nothing was counted twice.`);
};

/** A receipt and its line on the statement: one draft, with the bank's amount and the receipt's details. */
export const mergeDraft: Action = async (_, form) => {
  const { db } = await requireMember("/spending"), [from, into] = await Promise.all([pending(db, form.get("id")), pending(db, form.get("target"))]);
  if (!from || !into || from.id === into.id) return gone;
  const [a, b] = [from.entry, into.entry], spent = (b.kind ?? a.kind) === "spending";
  const entry: Entry = {
    ...b, kind: b.kind ?? a.kind, items: b.items ?? a.items, day: b.day ?? a.day,
    parts: spent ? b.parts ?? (a.cents === b.cents ? a.parts : null) : null, category: a.items && a.category ? a.category : b.category ?? a.category, share: b.share ?? (a.cents === b.cents ? a.share : null),
  };
  const result = await change(db, into, { entry, upload_id: into.upload_id ?? from.upload_id });
  if (result.error) return result;
  // If this second half fails, the pair is simply offered again.
  const { error } = await db.from("drafts").update({ status: "dismissed", decided_at: new Date().toISOString(), asking: false }).eq("id", from.id).eq("status", "pending");
  if (!error && into.upload_id) await tidy(db, [from.upload_id]);
  return saved(error);
};

// Payments already recorded -----------------------------------------------------

/** Makes a recorded payment the kind it should have been. Its amount and day never change. */
export const fixPayment: Action = async (_, form) => {
  const m = await loadMoney("/spending"), input = read(z.object({ id, do: z.enum(["transfer", "repaid", "refund", "bill"]), target: z.union([z.literal(""), id]) }), form);
  if (!input.success) return failed;
  const { do: what, target } = input.data;
  const payment = (await m.db.from("transactions").select(movementColumns).eq("id", input.data.id).maybeSingle()).data as Movement | null;
  if (!payment) return gone;
  const to = async (kind: string, more: object) => {
    const { data, error } = await m.db.from("transactions").update({ kind, ...more }).eq("id", payment.id).eq("kind", payment.kind).eq("delta_cents", payment.delta_cents).select("id");
    return error ? failed : data.length ? saved(null) : gone;
  };
  if (what === "transfer" && payment.kind === "spending" && payment.total_cents === null && m.savings.some((s) => s.id === target)) {
    const result = await to("savings", { savings_id: target, label: `${m.accountName(null)} to ${m.accountName(target)}`, category_id: null, parts: null, receipt_path: null });
    if (!result.error) await deleteReceipt(m.db, payment.receipt_path);
    return result;
  }
  if (what === "bill" && payment.kind === "spending") {
    const bill = m.bills.find((b) => b.id === target);
    return bill ? to("bill", { bill_id: bill.id, due_on: settles(bill, payment.occurred_on) ? bill.next : null, category_id: null, parts: null }) : gone;
  }
  if (payment.kind !== "income" || payment.to_savings_id) return gone;
  if (what === "refund") return to("refund", { payday_on: null });
  const cost = m.owed.find((o) => o.shared_id === target);
  if (what !== "repaid" || !cost || payment.delta_cents > cost.owed_cents) return gone;
  const result = await to("repaid", { shared_id: cost.shared_id, label: cost.label, payday_on: null, receipt_path: null });
  if (!result.error) await deleteReceipt(m.db, payment.receipt_path);
  return result;
};

export const dismissPaymentWarning: Action = async (_, form) => {
  const { db } = await requireMember("/spending"), input = read(z.object({ id, code: z.string().min(1).max(80) }), form);
  if (!input.success) return failed;
  const { data } = await db.from("transactions").select("dismissed").eq("id", input.data.id).maybeSingle();
  if (!data) return gone;
  return saved((await db.from("transactions").update({ dismissed: [...new Set([...data.dismissed as string[], input.data.code])] }).eq("id", input.data.id)).error);
};

/** A budget suggested for something typed in without one. Yes files it there, and no is remembered. */
export const answerSuggestion: Action = async (_, form) => {
  const { db } = await requireMember("/spending"), draft = await pending(db, form.get("id"));
  if (!draft?.payment_id || draft.source !== "typed") return gone;
  if (form.get("yes")) {
    if (!draft.entry.category || isNew(draft.entry.category)) return gone;
    // Only if it still has no budget: a choice the person made since then wins.
    const { error } = await db.from("transactions").update({ category_id: draft.entry.category }).eq("id", draft.payment_id).is("category_id", null).is("parts", null).in("kind", ["spending", "refund"]);
    if (error) return failed;
  }
  return saved((await db.from("drafts").delete().eq("id", draft.id)).error);
};

/** Photos and unclear names may go to Groq, or may not. Off means nothing is sent. */
export const setSmart: Action = async (_, form) => {
  const { db, member } = await requireMember("/account");
  const { error } = await db.from("settings").update({ smart_since: form.get("on") ? new Date().toISOString() : null }).eq("user_id", member.user_id);
  if (!error && !form.get("on")) await db.from("drafts").update({ asking: false }).eq("status", "pending").eq("asking", true);
  return saved(error);
};

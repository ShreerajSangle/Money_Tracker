"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { carryOn, saveDraft } from "@/app/actions/drafts";
import { amountText } from "@/lib/money/format";
import type { Cadence } from "@/lib/money/plan";
import { parseAmount } from "@/lib/money/parse";
import { kinds, type Entry, type Kind } from "@/lib/smart/entry";
import { ActionForm } from "./action-form";
import { Field } from "./forms";
import { Select } from "./money-fields";
import { budgetOptions } from "./options";
import { PartsField } from "./parts-field";
import { ShareFields } from "./share-fields";

type Named = { id: string; name: string };
export type Lists = { places: Named[]; savings: Named[]; bills: Named[]; owed: Named[]; currency: string; lastPeople: number | null; since: string; today: string };
const often: [Cadence, string][] = [["once", "Just once"], ["monthly", "Every month"], ["weekly", "Every week"], ["yearly", "Every year"]];

/** Every field of a draft. What it asks for follows from what kind of money movement it is. */
export function DraftEditor({ id, entry: e, lists }: { id: string; entry: Entry; lists: Lists }) {
  // An amount in another currency isn't carried over as if it were the same number here.
  const foreign = !!e.currency && e.currency !== lists.currency, first = e.cents === null || foreign ? "" : amountText(e.cents);
  const [kind, setKind] = useState<Kind | "">(e.kind ?? ""), [text, setText] = useState(first), [split, setSplit] = useState(!!e.parts);
  const cents = parseAmount(text), parts = e.parts?.map((p) => ({ category_id: p.category, cents: p.cents })) ?? null, places = budgetOptions(lists.places);
  const pick = (list: Named[], none: string): [string, string][] => [["", none], ...list.map((x): [string, string] => [x.id, x.name])];
  const offered = (Object.keys(kinds) as Kind[]).filter((k) => k === e.kind || !((k === "bill" && !lists.bills.length) || (k === "transfer" && !lists.savings.length) || (k === "repaid" && !lists.owed.length)));
  return (
    <ActionForm action={saveDraft} hidden={{ id }} submit="Save">
      <Select label="What is it?" name="kind" value={kind} onChange={(x) => setKind(x.target.value as Kind | "")} options={[["", "Choose"], ...offered.map((k): [string, string] => [k, kinds[k]])]} required />
      <Field label="Name" name="label" defaultValue={e.label} maxLength={120} autoComplete="off" required />
      <Field label="Amount" name="amount" inputMode="decimal" autoComplete="off" maxLength={18} defaultValue={first} onChange={(x) => setText(x.target.value)} hint={foreign && e.cents ? `It shows ${amountText(e.cents)} ${e.currency}. Enter what you paid in ${lists.currency}.` : "The full amount, before any sharing."} required />
      <Field label={kind === "unpaid" ? "Due" : "Day"} name="day" type="date" defaultValue={e.day ?? ""} min={kind === "unpaid" ? undefined : lists.since} max={kind === "unpaid" ? undefined : lists.today} required />
      {kind === "unpaid" && <Select label="How often does it come?" name="cadence" defaultValue={e.cadence ?? "once"} options={often} />}
      {kind === "bill" && <Select label="Which bill?" name="bill" defaultValue={e.bill ?? ""} options={pick(lists.bills, "Choose")} required />}
      {kind === "repaid" && <Select label="Which shared cost?" name="shared_cost" defaultValue={e.shared ?? ""} options={pick(lists.owed, "Choose")} required />}
      {kind === "transfer" && (
        <>
          <Select label="Which way?" name="way" defaultValue={e.out === false ? "in" : "out"} options={[["out", "From my main account"], ["in", "Into my main account"]]} />
          <Select label="The other account" name="account" defaultValue={e.account ?? ""} options={pick(lists.savings, "Choose")} required />
        </>
      )}
      {(kind === "spending" || kind === "bill" || kind === "unpaid") && <ShareFields key={kind === "spending" ? "s" : "b"} cents={cents} now={e.share ? { people: e.share.people, shareCents: e.share.cents, paidAll: e.share.paidAll } : undefined} lastPeople={lists.lastPeople} kind={kind === "spending" ? "spending" : "bill"} />}
      {(kind === "refund" || (kind === "spending" && !split)) && <Select label={kind === "refund" ? "Budget it comes off" : "Budget"} name="category" defaultValue={e.category ?? ""} options={places} />}
      {kind === "spending" && <PartsField cents={cents} now={parts} options={places} onChange={setSplit} />}
    </ActionForm>
  );
}

/** While something is being read, asks every few seconds and redraws the page only when there is news. Restarts the reading if it stopped. */
export function StillReading({ text, mark, slow }: { text: string; mark: string; slow: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let turn = 0;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      if (++turn % (slow ? 20 : 8) === 0) void carryOn().catch(() => {});
      const now = await fetch("/spending/reading", { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { mark: string } | null;
      if (now && now.mark !== mark) router.refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [router, mark, slow]);
  return <p role="status" className="text-soft">{text}</p>;
}

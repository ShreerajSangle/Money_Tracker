import { Check, ClipboardCheck, Image as Photo, Pencil, X } from "lucide-react";
import { answerSuggestion, approve, dismissPaymentWarning, dismissWarning, fixDraft, fixMany, fixPayment, linkDraft, mergeDraft, removeUpload, retryUpload } from "@/app/actions/drafts";
import { plural, shortDay } from "@/lib/money/format";
import type { Money } from "@/lib/money/load";
import type { Warning } from "@/lib/smart/checks";
import { categoryName, kinds, movedCents, type Draft, type Entry } from "@/lib/smart/entry";
import type { loadReview, Reviewed } from "@/lib/smart/review";
import { offered } from "@/lib/smart/rules";
import { ActionForm, Sheet } from "./action-form";
import { Badge, Card } from "./card";
import { DraftEditor, StillReading, type Lists } from "./draft-fields";
import { Field } from "./forms";
import { ItemIcon } from "./icons";

const SHOWN = 30;
const from = { photo: "from a photo", pdf: "from a PDF", statement: "from your statement", typed: "" };

/** What one draft would do if it were approved, in a line. */
function about(e: Entry, m: Money): string {
  const { money } = m;
  if (!e.kind) return "Not sure what this is";
  if (e.kind === "transfer") return e.account ? (e.out === false ? `From ${m.accountName(e.account)}` : `To ${m.accountName(e.account)}`) : kinds.transfer;
  if (e.kind === "repaid") { const cost = m.owed.find((o) => o.shared_id === e.shared); return cost ? `Paid back for ${cost.label}` : kinds.repaid; }
  if (e.kind === "bill") return m.bills.find((b) => b.id === e.bill)?.name.concat(" bill") ?? kinds.bill;
  const place = e.parts ? `Split between ${plural(e.parts.length, "budget")}` : categoryName(e.category, m.budgets);
  const share = e.share && e.cents ? (e.share.paidAll ? `, ${money(e.share.cents)} yours, ${money(e.cents - e.share.cents)} owed to you` : `, your share of ${money(e.cents)}`) : "";
  return `${e.kind === "spending" ? place ?? "No budget" : e.kind === "refund" ? `Refund${place ? `, ${place}` : ""}` : kinds[e.kind]}${share}`;
}

function DraftRow({ d, m, lists }: { d: Reviewed; m: Money; lists: Lists }) {
  const e = d.entry, moved = movedCents(e), b = m.budgets.find((x) => x.id === (e.category ?? e.parts?.[0]?.category)), foreign = !!e.currency && e.currency !== m.settings.currency;
  const comesIn = e.out === false && e.kind !== "unpaid";
  const editor = <DraftEditor id={d.id} entry={e} lists={lists} />;
  return (
    <li className="grid gap-2 py-3">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
        <ItemIcon icon={b?.icon} color={b?.color} />
        <div className="min-w-0">
          <p className="truncate font-medium">{e.label}</p>
          <p className="small text-soft">{e.day ? `${e.kind === "unpaid" ? "Due " : ""}${shortDay(e.day)}` : "No date"}, {from[d.source]}</p>
          <p className="small">{about(e, m)}</p>
        </div>
        <p className="text-right font-semibold">{moved === null ? "No amount" : foreign ? `${(moved / 100).toFixed(2)} ${e.currency}` : `${comesIn ? "+" : ""}${m.money(moved)}`}</p>
      </div>
      {d.warnings.map((w) => <WarningLine key={w.code} w={w} editor={editor} name={e.label}
        fix={w.fix?.do === "link" ? linkDraft : w.fix?.do === "merge" ? mergeDraft : fixDraft} hidden={{ id: d.id }} dismiss={dismissWarning} />)}
      <div className="flex flex-wrap items-center gap-1">
        <Sheet title="Check this entry" trigger={<><Pencil aria-hidden size={16} />Edit</>} className="chip" label={`Edit ${e.label}`}>{editor}</Sheet>
        {d.warnings.length === 0 && <ActionForm action={approve} hidden={{ draft: d.id }} className="contents" said={`${e.label} is added.`} buttonClass="chip" buttonLabel={`Approve ${e.label}`} submit={<><Check aria-hidden size={16} />Approve</>} />}
        {d.upload_id && <a href={`/receipts/${d.upload_id}`} target="_blank" rel="noreferrer" className="chip" aria-label={`See the file for ${e.label}`}><Photo aria-hidden size={16} />See file</a>}
        <ActionForm action={fixDraft} hidden={{ id: d.id, do: "discard" }} ask={`Discard ${e.label}? It won’t be recorded.`} yes="Discard" said="Discarded." className="contents" buttonClass="chip" buttonLabel={`Discard ${e.label}`} submit={<><X aria-hidden size={16} />Discard</>} />
      </div>
      {e.items && (
        <details className="small">
          <summary className="min-h-11 cursor-pointer content-center font-medium">{plural(e.items.length, "item")} on it</summary>
          <ul className="grid grid-cols-1 gap-1 pb-2">{e.items.map((i, n) => <li key={n} className="flex justify-between gap-4"><span className="min-w-0 truncate">{i.name}</span><span>{i.cents === null ? "No price" : m.money(i.cents)}</span></li>)}</ul>
        </details>
      )}
    </li>
  );
}

/** A likely mistake beside the entry it is about: why, a way to fix it, and a way to say it's fine. */
export function WarningLine({ w, editor, fix, dismiss, hidden, name, ask }: {
  w: Warning; editor?: React.ReactNode; fix: typeof fixDraft; dismiss: typeof dismissWarning; hidden: { id: string }; name: string; ask?: string;
}) {
  return (
    <div className="grid gap-2 rounded-2xl bg-well px-3 py-2.5">
      <p className="small">{w.text}</p>
      <div className="flex flex-wrap gap-1.5">
        {w.fix && (w.fix.do === "edit" ? editor && <Sheet title="Check this" trigger={w.fix.text} className="chip" label={`${w.fix.text}: ${name}`}>{editor}</Sheet>
          : <ActionForm action={fix} hidden={{ ...hidden, do: w.fix.do, target: w.fix.id ?? "" }} ask={ask} yes={w.fix.text} className="contents" buttonClass="chip" buttonLabel={`${w.fix.text}: ${name}`} submit={<span>{w.fix.text}</span>} />)}
        {w.ok && <ActionForm action={dismiss} hidden={{ ...hidden, code: w.code }} className="contents" buttonClass="chip" buttonLabel={`${w.ok}: ${name}`} submit={<span>{w.ok}</span>} />}
      </div>
    </div>
  );
}

/** The same question about several entries, answered once. */
function ForAll({ m, drafts }: { m: Money; drafts: Reviewed[] }) {
  const open = drafts.filter((d) => d.entry.kind !== "unpaid" && d.warnings.some((w) => w.code === "day")), ids = (list: Reviewed[]) => list.map((d) => <input key={d.id} type="hidden" name="draft" value={d.id} />);
  const box = "mt-2 grid gap-2 rounded-2xl bg-well px-3 py-2.5", old = open.filter((d) => d.entry.day && d.entry.day < m.openedOn);
  const photos = [...Map.groupBy(open.filter((d) => d.upload_id), (d) => d.upload_id!)].flatMap(([upload, all]) => {
    const none = all.filter((d) => !d.entry.day), said = all.filter((d) => d.entry.day && !old.includes(d) && d.seen.doubts.includes("said"));
    return [
      none.length > 1 && (
        <ActionForm key={`${upload} none`} action={fixMany} hidden={{ do: "day" }} className={box} buttonClass="chip justify-self-start" submit={<span>Use for all {none.length}</span>}>
          <Field label={`${none.length} entries from one photo have no date. When were they?`} name="day" type="date" defaultValue={m.today} min={m.openedOn} max={m.today} required />{ids(none)}
        </ActionForm>
      ),
      said.length > 1 && (
        <ActionForm key={`${upload} said`} action={fixMany} hidden={{ do: "said" }} className={box} buttonClass="chip justify-self-start" submit={<span>Yes, for all {said.length}</span>}>
          <p className="small">{said.length} entries from one photo say “Today” or “Yesterday”. Was the photo taken on the day you added it?</p>{ids(said)}
        </ActionForm>
      ),
    ];
  });
  return (
    <>
      {photos}
      {old.length > 1 && (
        <ActionForm action={fixMany} hidden={{ do: "old" }} className={box} buttonClass="chip justify-self-start" submit={<span>Discard these {old.length}</span>} ask={`Discard ${old.length} entries? They won’t be recorded.`} yes="Discard" said="Discarded.">
          <p className="small">{old.length} entries are from before {shortDay(m.openedOn)}, so they’re already in your opening balance.</p>{ids(old)}
        </ActionForm>
      )}
    </>
  );
}

/** Everything read from files, waiting for a yes. Shown only when there is something in it. */
export function ReviewCard({ m, review }: { m: Money; review: Awaited<ReturnType<typeof loadReview>> }) {
  const { drafts, uploads, working } = review, look = drafts.filter((d) => d.warnings.length > 0), ready = drafts.filter((d) => d.warnings.length === 0);
  if (!drafts.length && !uploads.length) return null;
  const lists: Lists = {
    places: offered(m.budgets), savings: m.savings.map(({ id, name }) => ({ id, name })), bills: m.bills.map(({ id, name }) => ({ id, name })),
    owed: m.owed.map((o) => ({ id: o.shared_id, name: `${o.label}, ${m.money(o.owed_cents)} owed` })), currency: m.settings.currency, lastPeople: m.lastPeople, since: m.openedOn, today: m.today,
  };
  const held = uploads.filter((u) => u.problem), reading = uploads.length - held.length, shown = ready.slice(0, SHOWN);
  return (
    <Card title="To review" icon={ClipboardCheck} className="mb-5" badge={<Badge>{plural(drafts.length, "entry", "entries")}</Badge>}>
      <div id="review" className="grid scroll-mt-6 grid-cols-1 gap-x-10 gap-y-6 lg:grid-cols-2">
        {(working || held.length > 0) && (
          <div className="grid gap-2 lg:col-span-2">
            {working && <StillReading mark={review.mark} slow={!reading && !drafts.some((d) => d.asking)} text={reading ? `Reading ${plural(reading, "file")}. You can leave this page.` : drafts.some((d) => d.asking) ? "Working out a few entries." : "Waiting to read the rest. You can add it by hand instead."} />}
            {held.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-well px-3 py-2.5">
                <div className="min-w-0 flex-1 basis-56"><p className="truncate font-medium">{u.name}</p><p className="small">{u.problem}</p></div>
                {u.status === "failed" && <ActionForm action={retryUpload} hidden={{ id: u.id }} className="contents" buttonClass="chip" buttonLabel={`Try ${u.name} again`} submit={<span>Try again</span>} />}
                <ActionForm action={removeUpload} hidden={{ id: u.id }} className="contents" buttonClass="chip" buttonLabel={`Remove ${u.name}`} submit={<span>Remove</span>} />
              </div>
            ))}
          </div>
        )}
        {look.length > 0 && (
          <section aria-labelledby="needs-review" className={`min-w-0 ${ready.length ? "" : "lg:col-span-2"}`}>
            <h3 id="needs-review" className="font-semibold">Needs review ({look.length})</h3>
            <ForAll m={m} drafts={look} />
            <ul className="divide-y divide-line">{look.slice(0, SHOWN).map((d) => <DraftRow key={d.id} d={d} m={m} lists={lists} />)}</ul>
            {look.length > SHOWN && <p className="small text-soft">{plural(look.length - SHOWN, "more")} after these.</p>}
          </section>
        )}
        {ready.length > 0 && (
          <section aria-labelledby="ready" className={`min-w-0 ${look.length ? "" : "lg:col-span-2"}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="ready" className="font-semibold">Ready ({ready.length})</h3>
              <ActionForm action={approve} className="contents" submit={ready.length > SHOWN ? `Approve these ${SHOWN}` : `Approve all ready (${ready.length})`} busy="Adding…">
                {shown.map((d) => <input key={d.id} type="hidden" name="draft" value={d.id} />)}
              </ActionForm>
            </div>
            <ul className="divide-y divide-line">{shown.map((d) => <DraftRow key={d.id} d={d} m={m} lists={lists} />)}</ul>
            {ready.length > SHOWN && <p className="small text-soft">{plural(ready.length - SHOWN, "more")} after these.</p>}
          </section>
        )}
      </div>
    </Card>
  );
}

/** Warnings on something already recorded. A fix changes its kind, never its amount, and only when pressed. */
export function PaymentWarnings({ id, name, warnings, editor }: { id: string; name: string; warnings: Warning[]; editor?: React.ReactNode }) {
  return warnings.map((w) => <WarningLine key={w.code} w={w} name={name} editor={editor} hidden={{ id }} fix={fixPayment} dismiss={dismissPaymentWarning} ask={`${w.fix?.text}? The amount and day stay the same.`} />);
}

export function BudgetSuggestion({ draft, name, budget }: { draft: Draft; name: string; budget: string }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <p className="small text-soft">File it under {budget}?</p>
      <ActionForm action={answerSuggestion} hidden={{ id: draft.id, yes: "1" }} className="contents" buttonClass="chip" buttonLabel={`Yes, file ${name} under ${budget}`} submit={<span>Yes</span>} />
      <ActionForm action={answerSuggestion} hidden={{ id: draft.id }} className="contents" buttonClass="chip" buttonLabel={`No, leave ${name} as it is`} submit={<span>No</span>} />
    </div>
  );
}

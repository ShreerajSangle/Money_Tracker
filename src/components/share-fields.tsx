"use client";

import { Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { amountText } from "@/lib/money/format";
import { parseAmount } from "@/lib/money/parse";
import { shareOf } from "@/lib/money/plan";
import { useMoney } from "./currency";
import { Field } from "./forms";

/** No number of people means the share was typed by hand. */
export type Shared = { people: number | null; shareCents: number; paidAll: boolean };
const words = {
  spending: { who: "Who paid?", me: "I paid it all", other: "Someone else" },
  bill: { who: "What do you pay?", me: "The full bill", other: "Only my share" },
};

/** The whole amount is typed once. This works out one person's part of it. */
export function ShareFields({ cents, now, lastPeople, kind = "spending" }: { cents: number | null; now?: Shared; lastPeople: number | null; kind?: keyof typeof words }) {
  const { money } = useMoney();
  const [on, setOn] = useState(!!now), [people, setPeople] = useState(String(now?.people ?? lastPeople ?? "")), [paid, setPaid] = useState(now ? (now.paidAll ? "me" : "other") : "");
  const [how, setHow] = useState(now ? (now.people ? "equal" : "own") : ""), [own, setOwn] = useState(now && !now.people ? amountText(now.shareCents) : "");
  const box = useRef<HTMLDivElement>(null);
  // Saving clears the form. Close this again too.
  useEffect(() => {
    const form = box.current?.closest("form"), clear = () => { setOn(!!now); if (!now) { setPaid(""); setHow(""); setOwn(""); } };
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, [now]);
  const count = Number(people), mine = parseAmount(own), text = words[kind];
  const split = !cents ? null : how === "own" ? (mine && mine < cents ? { share: mine, rest: cents - mine } : null) : how === "equal" && Number.isInteger(count) && count >= 2 && count <= 50 ? shareOf(cents, count) : null;
  return (
    <div ref={box} className="grid gap-3">
      <label className="chip justify-self-start"><input type="checkbox" name="shared" className="sr-only" checked={on} onChange={(e) => setOn(e.target.checked)} /><Users aria-hidden size={16} />Share this cost</label>
      {on && (
        <>
          <fieldset>
            <legend className="mb-1.5 font-medium">How is it split?</legend>
            <div className="flex flex-wrap gap-1.5">
              {([["equal", "Equally"], ["own", "I’ll enter my share"]] as const).map(([v, name]) => <label key={v} className="chip"><input type="radio" name="how" value={v} checked={how === v} onChange={() => setHow(v)} required className="sr-only" />{name}</label>)}
            </div>
          </fieldset>
          {how === "own" && <Field label="Your share" name="share" inputMode="decimal" autoComplete="off" maxLength={18} value={own} onChange={(e) => setOwn(e.target.value)} required />}
          {how === "equal" && <Field label="How many people, counting you" name="people" type="number" inputMode="numeric" min={2} max={50} step={1} value={people} onChange={(e) => setPeople(e.target.value)} required />}
          <fieldset>
            <legend className="mb-1.5 font-medium">{text.who}</legend>
            <div className="flex flex-wrap gap-1.5">
              {(["me", "other"] as const).map((v) => <label key={v} className="chip"><input type="radio" name="paid" value={v} checked={paid === v} onChange={() => setPaid(v)} required className="sr-only" />{text[v]}</label>)}
            </div>
          </fieldset>
          <p aria-live="polite" className="font-medium">
            {split ? <>Your share is {money(split.share)} of {money(cents!)}.{paid === "me" && ` The other ${money(split.rest)} will be owed to you.`}</> : how === "own" ? "Your share should be less than the full amount." : "Enter the full amount and how it’s split."}
          </p>
        </>
      )}
    </div>
  );
}

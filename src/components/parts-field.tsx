"use client";

import { Plus, Split as SplitIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { amountText } from "@/lib/money/format";
import { parseAmount } from "@/lib/money/parse";
import type { Part } from "@/lib/money/plan";
import { useMoney } from "./currency";

type Row = { key: number; category: string; amount: string };
const rowsOf = (parts?: Part[] | null): Row[] => (parts?.length ? parts : [{ category_id: null, cents: 0 }, { category_id: null, cents: 0 }]).map((p, key) => ({ key, category: p.category_id ?? "", amount: p.cents ? amountText(p.cents) : "" }));

/** One payment, several budgets. What is left to place is worked out as you type. */
export function PartsField({ cents, now, options, onChange }: { cents: number | null; now?: Part[] | null; options: [string, string][]; onChange?: (on: boolean) => void }) {
  const { money } = useMoney();
  const [on, setOn] = useState(!!now), [rows, setRows] = useState(() => rowsOf(now));
  const box = useRef<HTMLDivElement>(null), used = useRef(rows.length);
  useEffect(() => {
    const form = box.current?.closest("form"), clear = () => { setOn(!!now); setRows(rowsOf(now)); };
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, [now]);
  const set = (key: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const left = cents === null ? null : cents - rows.reduce((n, r) => n + (parseAmount(r.amount) ?? 0), 0);
  return (
    <div ref={box} className="grid gap-3">
      <label className="chip justify-self-start"><input type="checkbox" name="split" className="sr-only" checked={on} onChange={(e) => { setOn(e.target.checked); onChange?.(e.target.checked); }} /><SplitIcon aria-hidden size={16} />Split between budgets</label>
      {on && (
        <>
          {rows.map((r, i) => (
            <div key={r.key} role="group" aria-label={`Part ${i + 1}`} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-center gap-2">
              <select name="part-category" aria-label="Budget" className="field" value={r.category} onChange={(e) => set(r.key, { category: e.target.value })}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
              <input name="part-amount" aria-label="Amount" className="field" inputMode="decimal" autoComplete="off" maxLength={18} placeholder="0" value={r.amount} onChange={(e) => set(r.key, { amount: e.target.value })} required />
              <button type="button" className="icon-button" aria-label={`Remove part ${i + 1}`} disabled={rows.length < 3} onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}><X aria-hidden size={16} /></button>
            </div>
          ))}
          {rows.length < 20 && <button type="button" className="chip justify-self-start" onClick={() => setRows((all) => [...all, { key: used.current++, category: "", amount: left && left > 0 ? amountText(left) : "" }])}><Plus aria-hidden size={16} />Another budget</button>}
          <p aria-live="polite" className={`font-medium ${left ? "text-alert" : ""}`}>{left === null ? "Enter the full amount first." : left === 0 ? "It all adds up." : left > 0 ? `${money(left)} still to place.` : `${money(-left)} too much.`}</p>
        </>
      )}
    </div>
  );
}

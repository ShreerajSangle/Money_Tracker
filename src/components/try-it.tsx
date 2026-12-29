"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { DotNumber } from "@/components/dot-number";
import { Water } from "@/components/water";
import { moneyIn } from "@/lib/money/format";
import { parseQuickAdd } from "@/lib/money/parse";

const START = 18400, { money } = moneyIn("EUR");
const ideas = ["Lunch 12", "Cinema 15", "Groceries 46.20"];

/** The app's own quick add, on made-up money. Nothing typed here is sent or kept. */
export function TryIt() {
  const [bought, setBought] = useState<{ label: string; cents: number }[]>([]), [text, setText] = useState(""), [problem, setProblem] = useState("");
  const left = START - bought.reduce((n, b) => n + b.cents, 0);
  const add = (words: string) => {
    const found = parseQuickAdd(words);
    if (!found) return setProblem("Add a price too, like coffee 4.50.");
    if (found.cents > left) return setProblem(`That’s more than the ${money(left)} left. In the app it would show you’re short.`);
    setBought((b) => [found, ...b]); setText(""); setProblem("");
  };
  return (
    <section aria-label="Try it" className="card card-midnight flex min-h-[27rem] flex-col">
      <Water level={(left / START) * 0.78} coins />
      <div className="flex items-center justify-between gap-3"><h2 className="text-[1.0625rem] font-semibold">Safe to spend</h2><span className="small text-soft">Example money</span></div>
      <div aria-live="polite" className="mt-4">
        <DotNumber value={money(left)} className="h-16 max-sm:h-12" />
        <p className="mt-3">until payday, Friday</p>
      </div>
      <ul aria-label="Just added" className="mt-5 grid min-h-14 content-start gap-1">
        {bought.slice(0, 2).map((b, i) => <li key={bought.length - i} className="truncate text-soft">{b.label}, {money(b.cents)}</li>)}
      </ul>
      <form className="mt-auto grid gap-3 pt-4" onSubmit={(e) => { e.preventDefault(); add(text); }}>
        <label htmlFor="bought" className="font-medium">What did you buy?</label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input id="bought" className="field" placeholder="Like coffee 4.50" autoComplete="off" maxLength={60} value={text} aria-describedby="bought-problem" aria-invalid={!!problem} onChange={(e) => { setText(e.target.value); setProblem(""); }} />
          <button className="button"><Plus aria-hidden size={18} />Add it</button>
        </div>
        <p id="bought-problem" role="alert" className="font-medium text-alert empty:hidden">{problem}</p>
        <div className="flex flex-wrap gap-1.5">
          {ideas.map((idea) => <button type="button" key={idea} className="chip" onClick={() => add(idea)}>{idea}</button>)}
          {bought.length > 0 && <button type="button" className="chip" onClick={() => { setBought([]); setProblem(""); }}>Start again</button>}
        </div>
      </form>
    </section>
  );
}

import type { ReactNode } from "react";
import { todayIn, type Day } from "@/lib/money/dates";
import { longDay } from "@/lib/money/format";
import { Clock } from "./live";

export function PageHead({ title, remark, facts, action, today = todayIn("Europe/Dublin") }: { today?: Day; title: string; remark?: string; facts?: ReactNode[]; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div className="min-w-0">
        {/* Side by side where there is room for both, one under the other where there isn't. */}
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1"><h1 className="display">{title}</h1>{remark && <p className="remark">{remark}</p>}</div>
        <ul className="mt-3 flex flex-wrap gap-x-7 gap-y-1 text-soft [&_b]:font-semibold [&_b]:text-ink">
          <li>{longDay(today)} <Clock today={today} /></li>
          {facts?.map((fact, i) => <li key={i}>{fact}</li>)}
        </ul>
      </div>
      {action}
    </header>
  );
}

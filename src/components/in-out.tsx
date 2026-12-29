"use client";

import Link from "next/link";
import { useState } from "react";
import { useMoney } from "./currency";

export type InOutMonth = { month: string; name: string; inCents: number; outCents: number; href: string; on: boolean };

/** Up to six months of money in and out, side by side. Pointing at one names its amounts, and pressing it opens that month. */
export function InOut({ months }: { months: InOutMonth[] }) {
  const { money } = useMoney(), [over, setOver] = useState<string | null>(null);
  const shown = months.find((x) => x.month === over) ?? months.find((x) => x.on) ?? months.at(-1)!;
  const most = Math.max(1, ...months.flatMap((x) => [x.inCents, x.outCents]));
  return (
    <>
      <p aria-hidden className="text-lg font-medium leading-snug">{shown.name}: {money(shown.inCents)} in, {money(shown.outCents)} out.</p>
      <ul className="mt-auto flex justify-around gap-2 pt-8 sm:gap-4">
        {months.map((x) => (
          <li key={x.month} className="min-w-0 max-w-40 flex-1">
            <Link href={x.href} scroll={false} aria-current={x.on ? "true" : undefined} aria-label={`${x.name}: ${money(x.inCents)} in, ${money(x.outCents)} out`} className="row-link mx-0 px-1.5 text-center"
              onPointerEnter={() => setOver(x.month)} onPointerLeave={() => setOver(null)} onFocus={() => setOver(x.month)} onBlur={() => setOver(null)}>
              <span className="flex h-44 items-end justify-center gap-1">
                {[x.inCents, x.outCents].map((cents, i) => <span key={i} className="max-w-10 flex-1 rounded-md" style={{ height: `${Math.max(1.5, (cents / most) * 100)}%`, background: i ? "var(--ink)" : "color-mix(in oklab, var(--ink) 38%, transparent)" }} />)}
              </span>
              <span className={`small mt-2 block ${x.on ? "font-semibold" : "text-soft"}`}>{x.name.slice(0, 3)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

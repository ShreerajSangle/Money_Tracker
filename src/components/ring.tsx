"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { arcs } from "@/lib/money/figures";
import { DotNumber } from "./dot-number";

export type Part = { id: string; cents: number; color: string };

/** Parts of a whole, drawn round. What isn't used up stays open. The words in the middle, or beside it, say the same. */
export function Ring({ parts, whole = 0, label, on, className = "w-44", stroke = 13, children }: { parts: Part[]; whole?: number; label: string; on?: string | null; className?: string; stroke?: number; children?: ReactNode }) {
  const turns = arcs(parts.map((p) => p.cents), whole), several = turns.filter((t) => t.size > 0).length > 1;
  return (
    <div className={`relative grid aspect-square shrink-0 place-items-center ${className}`}>
      <svg role="img" aria-label={label} viewBox="0 0 120 120" className="absolute inset-0 size-full -rotate-90">
        <circle cx="60" cy="60" r={59 - stroke / 2} fill="none" stroke="var(--well)" strokeWidth={stroke} />
        {parts.map((p, i) => turns[i].size > 0 && (
          <circle key={p.id} className="arc" cx="60" cy="60" r={59 - stroke / 2} fill="none" pathLength={100} strokeWidth={stroke} stroke={p.color} opacity={on && on !== p.id ? 0.25 : 1}
            strokeDasharray={`${Math.max(0.6, turns[i].size - (several ? 0.9 : 0))} 100`} strokeDashoffset={-turns[i].from} />
        ))}
      </svg>
      {children && <div className="relative grid max-w-[68%] justify-items-center gap-1.5 text-center">{children}</div>}
    </div>
  );
}

export type Row = Part & { name: string; text: string; of?: string; alert?: boolean; href?: string; side?: ReactNode };

/** A ring beside its list. Pointing at a row, or reaching it with the keyboard, puts that one in the middle and fades the rest. */
export function RingList({ rows, whole, label, big, small, chosen = null, className = "" }: { rows: Row[]; whole?: number; label: string; big: string; small: string; chosen?: string | null; className?: string }) {
  const [over, setOver] = useState<string | null>(null);
  const on = over ?? chosen, row = rows.find((r) => r.id === on);
  return (
    <div className={`ring-box ${className}`}><div className="ring-list">
      <Ring parts={rows} whole={whole} label={label} on={row ? on : null} className="mx-auto w-44 max-w-full">
        <DotNumber value={row?.text ?? big} className="h-6" />
        <span className="small w-full truncate text-soft">{row ? row.name : small}</span>
      </Ring>
      <ul className="min-w-0">
        {rows.map((r) => {
          const line = (
            <>
              <svg aria-hidden width="12" height="12" className="shrink-0"><rect width="12" height="12" rx="3" fill={r.color} /></svg>
              <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
              <span className="amount"><b className={`font-semibold ${r.alert ? "text-alert" : ""}`}>{r.text}</b>{r.of && <span className="text-soft"> of {r.of}</span>}</span>
            </>
          );
          return (
            <li key={r.id} className="ring-row" data-dim={(row && row.id !== r.id) || undefined} onPointerEnter={() => setOver(r.id)} onPointerLeave={() => setOver(null)} onFocus={() => setOver(r.id)} onBlur={() => setOver(null)}>
              {r.href ? <Link href={r.href} scroll={false} aria-current={chosen === r.id ? "true" : undefined} className="row-link min-w-0 flex-1"><span className="flex items-center gap-2.5">{line}</span></Link> : <span className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5">{line}</span>}
              {r.side && <span className="ring-side">{r.side}</span>}
            </li>
          );
        })}
      </ul>
    </div></div>
  );
}

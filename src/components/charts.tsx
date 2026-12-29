import Link from "next/link";
import type { ReactNode } from "react";
import { daysBetween } from "@/lib/money/dates";
import { percent, type MoneyText } from "@/lib/money/format";
import type { Point } from "@/lib/money/plan";
import { Scrub } from "./scrub";

export function Bar({ value, of, color = "var(--ink)", label }: { value: number; of: number; color?: string; label: string }) {
  const share = of > 0 ? Math.min(1, Math.max(0, value / of)) : value > 0 ? 1 : 0;
  return (
    <span role="img" aria-label={`${label}: ${percent(value, of)}%`} className="block h-1.5 overflow-hidden rounded-full bg-well">
      <span className="block h-full rounded-full" style={{ width: `${share * 100}%`, background: color }} />
    </span>
  );
}

/** Parts of a whole, in one bar with a list of names and amounts under it. A part with an address opens the payments behind it. */
export function Split({ parts, label, money }: { money: MoneyText; parts: { name: string; cents: number; color: string; href?: string }[]; label: string }) {
  const whole = parts.reduce((n, p) => n + Math.max(0, p.cents), 0); // refunds can take one below zero
  return (
    <div>
      {parts.length > 1 && <div role="img" aria-label={label} className="mb-4 flex h-6 gap-0.5 overflow-hidden rounded-lg bg-well">
        {parts.filter((p) => p.cents > 0).map((p) => <div key={p.name} style={{ width: `${(p.cents / whole) * 100}%`, background: p.color }} />)}
      </div>}
      <ul>
        {parts.map((p) => {
          const line = (
            <>
              <svg aria-hidden width="12" height="12" className="shrink-0"><rect width="12" height="12" rx="3" fill={p.color} /></svg>
              <span className="min-w-0 flex-1 truncate">{p.name}</span><span className="amount font-semibold">{money(p.cents)}</span>
            </>
          );
          return <li key={p.name}>{p.href ? <Link href={p.href} scroll={false} className="row-link"><span className="flex items-center gap-2.5">{line}</span></Link> : <span className="flex items-center gap-2.5 py-1">{line}</span>}</li>;
        })}
      </ul>
    </div>
  );
}

export function Bars({ bars, label, money }: { money: MoneyText; bars: { key: string; name: string; cents: number; strong?: boolean; title?: string }[]; label: string }) {
  const most = Math.max(1, ...bars.map((b) => b.cents)), tall = (cents: number) => Math.max(1.5, (cents / most) * 100);
  return (
    <div className="mt-auto pt-11">
      <div className="relative">
        <div role="img" aria-label={label} className={`flex h-36 items-end ${bars.length > 20 ? "gap-0.5" : "gap-1.5"}`}>
          {bars.map((b) => <span key={b.key} className="flex h-full flex-1 items-end justify-center"><span className="block w-full max-w-10 rounded-md" style={{ minWidth: "3px", height: `${tall(b.cents)}%`, background: b.strong ? "var(--ink)" : "color-mix(in oklab, var(--ink) 38%, transparent)" }} /></span>)}
        </div>
        <Scrub guide={false} label="Look at each bar" spots={bars.map((b, i) => ({ x: ((i + 0.5) / bars.length) * 100, y: 100 - tall(b.cents), text: `${b.title ?? b.name}, ${money(b.cents)}` }))} />
      </div>
      <div aria-hidden className={`small mt-2 flex ${bars.length > 20 ? "gap-0.5" : "gap-1.5"}`}>{bars.map((b) => <span key={b.key} className={`flex min-w-0 flex-1 justify-center whitespace-nowrap ${b.strong ? "font-semibold" : "text-soft"}`}>{b.name || "\u00a0"}</span>)}</div>
    </div>
  );
}

const path = (points: { x: number; y: number }[]) => points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");

/**
 * Solid for what has happened, dotted for what is expected. `steps` holds each value until the next change.
 * `say` names a day in words, and turns on the label that follows the mouse, finger or arrow keys.
 * `spends` draws each day's spending along the bottom, on a scale of its own. `stops` puts something on the line.
 */
export function LineChart({ past = [], ahead = [], plan, mark, steps = false, say, spends, stops = [], label, from, to }: {
  past?: Point[]; ahead?: Point[]; plan?: Point[]; mark?: { point: Point; text: string }; steps?: boolean; label: string; from: string; to: string;
  say?: (p: Point) => string; spends?: Point[]; stops?: { key: string; point: Point; node: ReactNode }[];
}) {
  const all = [...past, ...ahead, ...(plan ?? [])];
  const days = [...new Set(all.map((p) => p.day))].sort();
  const values = all.map((p) => p.cents), low = Math.min(0, ...values), high = Math.max(...values, low + 1);
  const spot = (p: Point) => ({ x: (daysBetween(days[0], p.day) / Math.max(1, daysBetween(days[0], days.at(-1)!))) * 100, y: 100 - ((p.cents - low) / (high - low)) * 100 });
  const line = (points: Point[]) => path(points.map(spot).flatMap((p, i, list) => (steps && i ? [{ x: p.x, y: list[i - 1].y }, p] : [p])));
  const dot = (p: Point) => { const s = spot(p); return { left: `${s.x}%`, top: `${s.y}%` }; };
  const today = past.at(-1), each = [...past, ...ahead.filter((p) => p.day !== past.at(-1)?.day)], most = Math.max(1, ...(spends ?? []).map((p) => p.cents));
  const at = mark && spot(mark.point);
  return (
    <figure className="flex flex-1 flex-col pt-14">
      <div className="plot">
      <div role="img" aria-label={label} className="absolute inset-0">
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          {spends?.filter((p) => p.cents > 0).map((p) => { const { x } = spot(p), h = Math.max(1.5, (p.cents / most) * 26); return <line key={p.day} x1={x} x2={x} y1={100} y2={100 - h} stroke="currentColor" strokeWidth="5" opacity="0.4" vectorEffect="non-scaling-stroke" />; })}
          {past.length > 1 && <path d={`${line(past)} L${spot(today!).x} 100 L0 100 Z`} fill="currentColor" opacity="0.12" />}
          {low < 0 && <line x1="0" x2="100" y1={100 + (low / (high - low)) * 100} y2={100 + (low / (high - low)) * 100} stroke="var(--line)" vectorEffect="non-scaling-stroke" />}
          {plan && <path d={line(plan)} className="solid-line" opacity="0.45" style={{ strokeWidth: 1.25 }} />}
          <path d={line(past)} className="solid-line" />
          <path d={line(ahead)} className="dotted" />
        </svg>
        {today && <span aria-hidden className="absolute size-3 -translate-1/2 rounded-full bg-ink" style={dot(today)} />}
        {mark && at && (
          <>
            <span aria-hidden className="plot-mark absolute size-3 -translate-1/2 rounded-full border-[3px] border-ink bg-(--deep-dark)" style={dot(mark.point)} />
            <span className="pill plot-mark" style={{ left: `${at.x}%`, top: `${at.y}%`, transform: `translate(-${at.x}%, calc(-100% - 0.75rem))` }}>{mark.text}</span>
          </>
        )}
        {stops.map((s) => <span key={s.key} aria-hidden className="absolute -translate-1/2" style={dot(s.point)}>{s.node}</span>)}
      </div>
      {say && each.length > 1 && <Scrub label="Look at each day" spots={each.map((p) => ({ ...spot(p), text: say(p) }))} />}
      </div>
      <figcaption className="small mt-3 flex justify-between text-soft"><span>{from}</span><span>{to}</span></figcaption>
    </figure>
  );
}

/** Two amounts side by side, each as tall as it is large. */
export function Blocks({ rows }: { rows: { name: string; text: string; value: number }[] }) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="grid h-44 grid-cols-2 items-end gap-2">
      {rows.map((r, i) => (
        <li key={r.name} className={`grid min-w-0 content-end rounded-2xl p-3.5 ${i ? "bg-solid text-on-solid" : "bg-well"}`} style={{ height: `${40 + (Math.max(0, r.value) / most) * 60}%` }}>
          <span className="small truncate">{r.name}</span><span className="amount text-lg font-semibold">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** One square for each day or month of a stretch. Those gone by are faint, today is ringed, the rest are still to come. */
export function Left({ gone, all, label, columns = 7 }: { gone: number; all: number; label: string; columns?: number }) {
  return (
    <div role="img" aria-label={label} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {Array.from({ length: all }, (_, i) => <span key={i} className={`h-6 rounded-lg ${i < gone - 1 ? "bg-well" : "bg-ink"} ${i === gone - 1 ? "outline-2 outline-offset-2 outline-ink" : ""}`} />)}
    </div>
  );
}

/** Now against later, as two bars on one scale. */
export function Compare({ rows, color }: { rows: { name: string; text: string; value: number }[]; color?: string }) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="grid gap-3">
      {rows.map((r, i) => (
        <li key={r.name}>
          <p className="mb-1.5 flex justify-between gap-3"><span className="min-w-0 truncate">{r.name}</span><span className="amount font-semibold">{r.text}</span></p>
          <Bar value={r.value} of={most} label={r.name} color={i ? color : undefined} />
        </li>
      ))}
    </ul>
  );
}

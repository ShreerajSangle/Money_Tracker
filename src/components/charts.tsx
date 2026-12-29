import Link from "next/link";
import { daysBetween } from "@/lib/money/dates";
import { percent, type MoneyText } from "@/lib/money/format";
import type { Point } from "@/lib/money/plan";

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
  const most = Math.max(1, ...bars.map((b) => b.cents));
  return (
    <div role="img" aria-label={label} className={`flex h-44 items-end ${bars.length > 20 ? "gap-0.5" : "gap-1.5"}`}>
      {bars.map((b) => (
        <div key={b.key} title={`${b.title ?? b.name}: ${money(b.cents)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
          <div className="w-full max-w-10 rounded-md" style={{ height: `${Math.max(1.5, (b.cents / most) * 82)}%`, background: b.strong ? "var(--ink)" : "color-mix(in oklab, var(--ink) 38%, transparent)" }} />
          <span className={`small ${b.strong ? "font-semibold" : "text-soft"}`}>{b.name || "\u00a0"}</span>
        </div>
      ))}
    </div>
  );
}

const path = (points: { x: number; y: number }[]) => points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");

/** Solid for what has happened, dotted for what is expected. `steps` holds each value until the next change. */
export function LineChart({ past = [], ahead = [], plan, mark, steps = false, label, from, to }: {
  past?: Point[]; ahead?: Point[]; plan?: Point[]; mark?: { point: Point; text: string }; steps?: boolean; label: string; from: string; to: string;
}) {
  const all = [...past, ...ahead, ...(plan ?? [])];
  const days = [...new Set(all.map((p) => p.day))].sort();
  const values = all.map((p) => p.cents), low = Math.min(0, ...values), high = Math.max(...values, low + 1);
  const spot = (p: Point) => ({ x: (daysBetween(days[0], p.day) / Math.max(1, daysBetween(days[0], days.at(-1)!))) * 100, y: 100 - ((p.cents - low) / (high - low)) * 100 });
  const line = (points: Point[]) => path(points.map(spot).flatMap((p, i, list) => (steps && i ? [{ x: p.x, y: list[i - 1].y }, p] : [p])));
  const dot = (p: Point) => { const s = spot(p); return { left: `${s.x}%`, top: `${s.y}%` }; };
  const today = past.at(-1);
  const at = mark && spot(mark.point);
  return (
    <figure className="mt-auto pt-14">
      <div role="img" aria-label={label} className="relative h-40">
        <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          {past.length > 1 && <path d={`${line(past)} L${spot(today!).x} 100 L0 100 Z`} fill="currentColor" opacity="0.12" />}
          {low < 0 && <line x1="0" x2="100" y1={100 + (low / (high - low)) * 100} y2={100 + (low / (high - low)) * 100} stroke="var(--line)" vectorEffect="non-scaling-stroke" />}
          {plan && <path d={line(plan)} className="solid-line" opacity="0.45" style={{ strokeWidth: 1.25 }} />}
          <path d={line(past)} className="solid-line" />
          <path d={line(ahead)} className="dotted" />
        </svg>
        {today && <span aria-hidden className="absolute size-3 -translate-1/2 rounded-full bg-ink" style={dot(today)} />}
        {mark && at && (
          <>
            <span aria-hidden className="absolute size-3 -translate-1/2 rounded-full border-[3px] border-ink bg-(--deep-dark)" style={dot(mark.point)} />
            <span className="small absolute whitespace-nowrap rounded-full bg-solid px-3 py-1 font-semibold text-on-solid" style={{ left: `${at.x}%`, top: `${at.y}%`, transform: `translate(-${at.x}%, calc(-100% - 0.75rem))` }}>{mark.text}</span>
          </>
        )}
      </div>
      <figcaption className="small mt-3 flex justify-between text-soft"><span>{from}</span><span>{to}</span></figcaption>
    </figure>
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

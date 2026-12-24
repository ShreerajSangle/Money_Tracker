import type { ReactNode } from "react";
import { daysBetween } from "@/lib/money/dates";
import { percent, shortDay, type MoneyText } from "@/lib/money/format";
import type { Point } from "@/lib/money/plan";

export function Bar({ value, of, color = "var(--ink)", label }: { value: number; of: number; color?: string; label: string }) {
  const share = of > 0 ? Math.min(1, Math.max(0, value / of)) : value > 0 ? 1 : 0;
  return (
    <div role="img" aria-label={`${label}: ${percent(value, of)}%`} className="h-1.5 overflow-hidden rounded-full bg-well">
      <div className="h-full rounded-full" style={{ width: `${share * 100}%`, background: color }} />
    </div>
  );
}

/** Parts of a whole, in one bar with a list of names and amounts under it. */
export function Split({ parts, label, money }: { money: MoneyText; parts: { name: string; cents: number; color: string }[]; label: string }) {
  const whole = parts.reduce((n, p) => n + Math.max(0, p.cents), 0); // refunds can take one below zero
  return (
    <div>
      {parts.length > 1 && <div role="img" aria-label={label} className="mb-4 flex h-6 gap-0.5 overflow-hidden rounded-lg bg-well">
        {parts.filter((p) => p.cents > 0).map((p) => <div key={p.name} style={{ width: `${(p.cents / whole) * 100}%`, background: p.color }} />)}
      </div>}
      <ul className="grid grid-cols-1 gap-2">
        {parts.map((p) => (
          <li key={p.name} className="flex items-center gap-2.5">
            <svg aria-hidden width="12" height="12" className="shrink-0"><rect width="12" height="12" rx="3" fill={p.color} /></svg>
            <span className="min-w-0 flex-1 truncate">{p.name}</span><span className="font-semibold">{money(p.cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Ring({ parts, of, children, money }: { money: MoneyText; parts: { name: string; cents: number; color: string }[]; of: number; children: ReactNode }) {
  const spent = parts.reduce((n, p) => n + p.cents, 0), whole = Math.max(of, spent, 1);
  const shown = parts.filter((p) => p.cents > 0);
  return (
    <div className="relative mx-auto grid size-52 place-items-center text-center">
      <svg viewBox="0 0 120 120" role="img" aria-label={`${money(spent)} of ${money(of)} spent`} className="absolute inset-0 -rotate-90">
        <circle cx="60" cy="60" r="52" fill="none" stroke="var(--well)" strokeWidth="11" />
        {shown.map((p, i) => {
          const before = shown.slice(0, i).reduce((n, q) => n + q.cents, 0);
          const length = (p.cents / whole) * 100;
          return <circle key={p.name} cx="60" cy="60" r="52" fill="none" stroke={p.color} strokeWidth="11" pathLength={100} strokeDasharray={`${Math.max(0.4, length - 0.8)} 100`} strokeDashoffset={-(before / whole) * 100} />;
        })}
      </svg>
      <div className="relative">{children}</div>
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
          <p className="mb-1.5 flex justify-between gap-3"><span>{r.name}</span><span className="whitespace-nowrap font-semibold">{r.text}</span></p>
          <Bar value={r.value} of={most} label={r.name} color={i ? color : undefined} />
        </li>
      ))}
    </ul>
  );
}

export const dayLabel = (day: string, today: string) => (day === today ? "Today" : shortDay(day));

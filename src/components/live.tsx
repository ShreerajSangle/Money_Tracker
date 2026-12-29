"use client";

import { useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { todayIn, type Day } from "@/lib/money/dates";
import { countdown, counting } from "@/lib/money/figures";
import { useZone } from "./currency";
import { DotNumber } from "./dot-number";

// One timer for everything that ticks, and none when nothing does.
const watching = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const watch = (tell: () => void) => {
  watching.add(tell);
  timer ??= setInterval(() => watching.forEach((t) => t()), 1000);
  return () => { watching.delete(tell); if (!watching.size) { clearInterval(timer); timer = undefined; } };
};
/** The time in whole seconds. Null on the server, which can't know when the page will be read. */
const useNow = () => useSyncExternalStore(watch, () => Math.floor(Date.now() / 1000), () => null);

/** The time where the person is. When their day ends, the page loads the new one. */
export function Clock({ today }: { today: Day }) {
  const now = useNow(), zone = useZone(), router = useRouter();
  const over = now !== null && todayIn(zone, new Date(now * 1000)) > today;
  useEffect(() => { if (over) router.refresh(); }, [over, router]);
  if (now === null) return null;
  return <span>{new Intl.DateTimeFormat("en-IE", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now * 1000)}</span>;
}

/** Ticks for the eye. A screen reader gets `text`, which stays put. */
export function Countdown({ to, text }: { to: number; text: string }) {
  const now = useNow();
  if (now === null) return <span>{text}</span>;
  return <><span aria-hidden className="tabular-nums">{countdown(to - now * 1000)}</span><span className="sr-only">{text}</span></>;
}

/** The same dots, counting up or down when the amount changes while you watch. */
export function LiveNumber({ value, className }: { value: string; className?: string }) {
  const still = useReducedMotion(), [shown, setShown] = useState(value), before = useRef(value);
  useEffect(() => {
    const from = before.current;
    before.current = value;
    if (from === value) return;
    let frame = 0;
    const start = performance.now(), length = still ? 0 : 600;
    const step = (at: number) => {
      const share = length ? Math.min(1, (at - start) / length) : 1;
      setShown(counting(from, value, 1 - (1 - share) ** 3));
      if (share < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, still]);
  return <DotNumber value={shown} label={value} className={className} />;
}

export type Fact = { name: string; text: string; icon: ReactNode; to?: number };
const EACH = 4500;

/** The few things worth knowing right now, one at a time. It waits while you look at it, and stops for good once you choose one. */
export function Facts({ facts }: { facts: Fact[] }) {
  const still = useReducedMotion(), [at, setAt] = useState(0), [held, setHeld] = useState(false), [chosen, setChosen] = useState(false);
  const running = facts.length > 1 && !still && !held && !chosen;
  useEffect(() => {
    if (!running || document.documentElement.dataset.motion === "still") return;
    const next = setTimeout(() => setAt((n) => (n + 1) % facts.length), EACH);
    return () => clearTimeout(next);
  }, [running, at, facts.length]);
  const fact = facts[Math.min(at, facts.length - 1)];
  if (!fact) return null;
  return (
    <section aria-label="Right now" className="facts" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div key={fact.name} className="fact">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-well">{fact.icon}</span>
        <p className="min-w-0"><span className="small block truncate text-soft">{fact.name}</span><span className="block truncate font-semibold">{fact.to ? <Countdown to={fact.to} text={fact.text} /> : fact.text}</span></p>
      </div>
      {facts.length > 1 && (
        <div className="flex">
          {facts.map((f, i) => <button key={f.name} type="button" className="pip" aria-label={f.name} aria-pressed={f === fact} onClick={() => { setAt(i); setChosen(true); }}><span /></button>)}
        </div>
      )}
    </section>
  );
}

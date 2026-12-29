"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";

export type Spot = { x: number; y: number; text: string };

/** Lies over a chart and names the day under the mouse, the finger or the arrow keys. */
export function Scrub({ spots, label, guide = true }: { spots: Spot[]; label: string; guide?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const spot = at === null ? null : spots[Math.min(at, spots.length - 1)];
  const follow = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - box.left) / box.width) * 100;
    setAt(spots.reduce((best, s, i) => (Math.abs(s.x - x) < Math.abs(spots[best].x - x) ? i : best), 0));
  };
  const step = (e: KeyboardEvent) => {
    const to = { ArrowLeft: (at ?? spots.length) - 1, ArrowDown: (at ?? spots.length) - 1, ArrowRight: (at ?? -1) + 1, ArrowUp: (at ?? -1) + 1, Home: 0, End: spots.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.min(spots.length - 1, Math.max(0, to)));
  };
  if (!spots.length) return null;
  return (
    <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={1} aria-valuemax={spots.length} aria-valuenow={(at ?? 0) + 1} aria-valuetext={(spot ?? spots[0]).text} data-on={spot ? "" : undefined} className="scrub"
      onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setAt(null)} onPointerCancel={() => setAt(null)} onKeyDown={step} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setAt((n) => n ?? 0); }} onBlur={() => setAt(null)}>
      {spot && (
        <>
          {guide && <><span className="absolute inset-y-0 w-px -translate-x-1/2 bg-line" style={{ left: `${spot.x}%` }} /><span className="absolute size-3 -translate-1/2 rounded-full bg-ink" style={{ left: `${spot.x}%`, top: `${spot.y}%` }} /></>}
          <span className="pill" style={{ left: `${spot.x}%`, top: `${spot.y}%`, transform: `translate(-${spot.x}%, calc(-100% - 0.75rem))` }}>{spot.text}</span>
        </>
      )}
    </div>
  );
}

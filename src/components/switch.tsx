"use client";

import { useState, type ReactNode } from "react";

/** Two or three views of one card. All of them come with the page, so changing over is instant. */
export function Switch({ label, views }: { label: string; views: { name: string; view: ReactNode }[] }) {
  const [at, setAt] = useState(0);
  return (
    <>
      <div role="group" aria-label={label} className="card-switch">
        {views.map((v, i) => <button key={v.name} type="button" className="chip small" aria-pressed={i === at} onClick={() => setAt(i)}>{v.name}</button>)}
      </div>
      <div key={at} className="swap flex flex-1 flex-col">{views[at].view}</div>
    </>
  );
}

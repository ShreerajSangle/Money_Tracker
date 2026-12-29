import type { ReactNode } from "react";

/** A page of plain words: one column, its date, and nothing else competing. */
export function Reading({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  return (
    <article className="reading max-w-[65ch] pb-8 pt-8">
      <h1 className="headline-2">{title}</h1>
      {updated && <p className="small mb-8 mt-3 text-soft">Last changed {updated}.</p>}
      {children}
    </article>
  );
}

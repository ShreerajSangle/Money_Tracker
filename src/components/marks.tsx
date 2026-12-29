import { marksOf } from "@/lib/money/figures";

/** A hundred marks, each 1% of the whole. The names and amounts are listed under them. */
export function Marks({ parts, whole, label, className = "" }: { parts: { name: string; cents: number; color: string; text: string }[]; whole: number; label: string; className?: string }) {
  const colors = marksOf(parts, whole).flatMap((p) => Array.from({ length: p.marks }, () => p.color));
  return (
    <div className={className}>
      <svg role="img" aria-label={label} viewBox="0 0 400 34" className="block w-full">
        {Array.from({ length: 100 }, (_, i) => <rect key={i} x={i * 4 + 0.7} width="2.6" height="34" rx="1.3" fill={colors[i] ?? "var(--well)"} />)}
      </svg>
      <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-1.5">
        {parts.map((p) => <li key={p.name} className="flex max-w-full items-center gap-2"><svg aria-hidden width="12" height="12" className="shrink-0"><rect width="12" height="12" rx="3" fill={p.color} /></svg><span className="min-w-0 truncate text-soft">{p.name}</span><span className="amount font-semibold">{p.text}</span></li>)}
      </ul>
    </div>
  );
}

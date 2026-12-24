import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type Tone = "plain" | "burgundy" | "midnight" | "umber" | "moss";

export function Card({ title, icon: Icon, tone = "plain", badge, className = "", children }: {
  title: string; icon: LucideIcon; tone?: Tone; badge?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <section className={`card card-${tone} flex flex-col ${className}`}>
      <header className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2.5 text-[1.0625rem] font-medium">
          <Icon aria-hidden size={19} strokeWidth={1.9} />{title}
        </h2>
        {badge}
      </header>
      {children}
    </section>
  );
}

export function Badge({ good = false, children }: { good?: boolean; children: ReactNode }) {
  return <span className={`small rounded-full px-3 py-1 font-semibold ${good ? "bg-good text-on-good" : "bg-well text-ink"}`}>{children}</span>;
}

/** What is missing, why it helps, and the one thing to do about it. */
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid flex-1 content-center justify-items-start gap-1 py-4">
      <p className="font-semibold">{title}</p>
      {children && <p className="max-w-[46ch] text-soft">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

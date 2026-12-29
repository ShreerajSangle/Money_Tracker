import { ChevronDown, ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

type Tone = "plain" | "burgundy" | "midnight" | "umber" | "moss";

export function Card({ title, icon: Icon, tone = "plain", badge, foot, className = "", id, children }: {
  title: string; icon?: LucideIcon; tone?: Tone; badge?: ReactNode; foot?: ReactNode; className?: string; id?: string; children: ReactNode;
}) {
  return (
    <section id={id} className={`card card-${tone} flex flex-col ${className}`}>
      <header className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2.5 text-[1.0625rem] font-semibold">
          {Icon && <Icon aria-hidden size={19} strokeWidth={1.9} />}{title}
        </h2>
        {badge}
      </header>
      {children}
      {foot && <p className="card-foot">{foot}</p>}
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

/** Something worth having, but not worth showing first. Opens without scripts. */
export function Fold({ title, hint, className = "", children }: { title: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <details className={`fold ${className}`}>
      <summary><span className="min-w-0"><span className="font-semibold">{title}</span>{hint && <span className="small block text-soft">{hint}</span>}</span><ChevronDown aria-hidden size={18} className="fold-mark shrink-0" /></summary>
      {children}
    </details>
  );
}

/** Where a card carries on. */
export function More({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="more">{children}<ChevronRight aria-hidden size={16} /></Link>;
}

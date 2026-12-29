import Link from "next/link";
import { plans } from "./places";

export function PlanTabs({ here }: { here: (typeof plans)[number]["href"] }) {
  return (
    <nav aria-label="Plan" className="mb-5 flex flex-wrap gap-1.5">
      {plans.map((p) => <Link key={p.href} href={p.href} className="chip" aria-current={p.href === here ? "page" : undefined}>{p.label}</Link>)}
    </nav>
  );
}

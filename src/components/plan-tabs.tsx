import Link from "next/link";
import { plans } from "./places";

/** For phones, where these four share one place under Menu. A wide screen lists them beside the page. */
export function PlanTabs({ here }: { here: (typeof plans)[number]["href"] }) {
  return (
    <nav aria-label="Plan" className="mb-5 flex flex-wrap gap-1.5 md:hidden">
      {plans.map((p) => <Link key={p.href} href={p.href} className="chip" aria-current={p.href === here ? "page" : undefined}>{p.label}</Link>)}
    </nav>
  );
}

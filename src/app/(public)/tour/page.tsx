import { Lock, ScanText, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Bar, Compare, LineChart } from "@/components/charts";
import { TryIt } from "@/components/try-it";
import { moneyIn } from "@/lib/money/format";

export const metadata: Metadata = {
  title: { absolute: "Money tracker, see where your money went" },
  description: "Type what you bought and see what’s safe to spend. A private budget tracker that shows where your money went, what changed, and whether you’re on track.",
};

const { money } = moneyIn("EUR");
const spent = [["Groceries", 20200, 24000, "clay"], ["Food", 11850, 18000, "champagne"], ["Transport", 8290, 10000, "sage"]] as const;
const days = [0, 900, 2400, 5200, 6100, 9800, 12600, 15100, 19800, 22400, 25900, 31200];
const day = (n: number) => `2026-01-${String(n * 2 + 1).padStart(2, "0")}`;

/** What visitors see at the front address. Every figure on it is an example, and says so. */
export default function Page() {
  return (
    <>
      <section className="grid grid-cols-1 items-center gap-x-14 gap-y-8 pb-16 pt-6 lg:min-h-[34rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:pb-24">
        <div>
          <h1 className="headline">See where your money went.</h1>
          <p className="mb-7 mt-4 max-w-[34ch] text-xl leading-snug text-soft">Type what you bought. See what’s still safe to spend.</p>
          <Link href="/sign-in" className="button">Sign in</Link>
        </div>
        <TryIt />
      </section>

      <div className="panels">
        <section className="panel card card-moss">
          <div><h2 className="headline-2">Where did it go?</h2><p className="mt-3 max-w-[32ch] text-lg text-soft">Each budget, how much is used, and the payments behind it.</p></div>
          <ul className="grid gap-5">
            {spent.map(([name, cents, of, color]) => (
              <li key={name}><p className="mb-2 flex justify-between gap-4 text-lg"><span className="font-medium">{name}</span><span className="amount"><b className="font-semibold">{money(cents)}</b> <span className="text-soft">of {money(of)}</span></span></p><Bar value={cents} of={of} color={`var(--on-deep-${color})`} label={name} /></li>
            ))}
          </ul>
        </section>
        <section className="panel card card-burgundy">
          <div><h2 className="headline-2">What changed?</h2><p className="mt-3 max-w-[32ch] text-lg text-soft">The same days last month, next to these.</p></div>
          <div className="text-lg">
            <p className="mb-6 text-2xl font-medium leading-snug tracking-tight">Food was €38 higher.</p>
            <Compare color="var(--deep-soft)" rows={[{ name: "Last month", text: money(8050), value: 8050 }, { name: "This month", text: money(11850), value: 11850 }]} />
          </div>
        </section>
        <section className="panel card card-umber">
          <div><h2 className="headline-2">Am I on track?</h2><p className="mt-3 max-w-[32ch] text-lg text-soft">Your pace this month, and where it leads.</p></div>
          <LineChart past={days.map((cents, i) => ({ day: day(i), cents }))} ahead={[11, 12, 13, 14, 15].map((n) => ({ day: day(n), cents: 31200 + (n - 11) * 2800 }))} plan={[{ day: day(0), cents: 0 }, { day: day(15), cents: 52000 }]}
            mark={{ point: { day: day(11), cents: 31200 }, text: "Today €312" }} label="Example: €312 spent so far, a little under an even pace." from="1 Jan" to="31 Jan" />
        </section>
      </div>
      <p className="small mt-4 text-soft">Example figures.</p>

      <section aria-labelledby="yours" className="grid grid-cols-1 gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
        <h2 id="yours" className="headline-2">Yours alone.</h2>
        <ul className="grid gap-7 text-lg">
          <li className="flex gap-4"><Lock aria-hidden size={24} className="mt-0.5 shrink-0" /><p className="max-w-[48ch]">A password and a code from your phone when you sign in. Nobody else here can open your records.</p></li>
          <li className="flex gap-4"><ScanText aria-hidden size={24} className="mt-0.5 shrink-0" /><p className="max-w-[48ch]">Add a receipt photo or a bank statement if you like. Nothing counts until you approve it.</p></li>
          <li className="flex gap-4"><Trash2 aria-hidden size={24} className="mt-0.5 shrink-0" /><p className="max-w-[48ch]">Download it all, or delete it all, whenever you want.</p></li>
        </ul>
      </section>

      <section className="grid justify-items-start gap-5 border-t border-line py-14">
        <h2 className="headline-2">By invitation.</h2>
        <p className="max-w-[44ch] text-lg text-soft">There’s no public sign-up. If someone sent you a link, open that to begin.</p>
        <Link href="/sign-in" className="button">Sign in</Link>
      </section>
    </>
  );
}

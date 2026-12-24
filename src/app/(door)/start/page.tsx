import { redirect } from "next/navigation";
import { setUpMoney } from "@/app/actions/money";
import { ActionForm } from "@/components/action-form";
import { starterBudgets } from "@/components/icon-names";
import { Amount } from "@/components/money-fields";
import { DeviceZone, PaySettings } from "@/components/pay-settings";
import { requireMember } from "@/lib/access";

export const metadata = { title: "Set up" };

export default async function Page() {
  const { db } = await requireMember("/start");
  const { data, error } = await db.from("settings").select("payday_weekday").maybeSingle();
  if (error) throw new Error("Could not load your records");
  if (data) redirect("/");
  return (
    <>
      <h1 className="display">Where you stand today.</h1>
      <p className="remark mb-6 mt-1">Two minutes, once.</p>
      <ActionForm action={setUpMoney} submit="Start tracking" className="grid gap-5">
        <Amount label="In your bank right now" name="balance" placeholder="620.50" required hint="Everything you spend is counted from this." />
        <PaySettings cadence="" />
        <DeviceZone />
        <fieldset className="grid gap-3">
          <legend className="mb-1 font-medium">Monthly budgets</legend>
          <p className="small text-soft">What you’d like to keep each one under in a month. Leave any blank to skip it. You can add your own later, by the month or the year.</p>
          <div className="grid grid-cols-2 gap-3">{starterBudgets.map((b) => <Amount key={b.name} label={b.name} name={`limit-${b.name}`} placeholder="0" />)}</div>
        </fieldset>
      </ActionForm>
    </>
  );
}

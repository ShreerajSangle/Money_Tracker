import { redirect } from "next/navigation";
import { SetupSteps } from "@/components/setup-steps";
import { requireMember } from "@/lib/access";

export const metadata = { title: "Set up" };

export default async function Page() {
  const { db } = await requireMember("/start");
  const { data, error } = await db.from("settings").select("payday_weekday").maybeSingle();
  if (error) throw new Error("Could not load your records");
  if (data) redirect("/");
  return <SetupSteps />;
}

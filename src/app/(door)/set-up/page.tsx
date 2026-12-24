import { redirect } from "next/navigation";
import { PasswordForm } from "@/components/forms";
import { getAccess } from "@/lib/access";

export const metadata = { title: "Choose a password" };

export default async function Page() {
  const { step } = await getAccess();
  if (step === "no-access") redirect("/no-access");
  if (step !== "set-up") redirect("/");
  return (
    <>
      <p className="mb-1.5 text-soft">Step 1 of 2</p>
      <h1 className="display mb-6">Choose a password.</h1>
      <PasswordForm />
    </>
  );
}

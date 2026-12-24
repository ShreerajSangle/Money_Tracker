import { redirect } from "next/navigation";
import { AuthenticatorForm } from "@/components/forms";
import { getAccess } from "@/lib/access";

export const metadata = { title: "Connect an authenticator" };

export default async function Page() {
  const { step } = await getAccess();
  if (step === "no-access") redirect("/no-access");
  if (step !== "set-up") redirect("/");
  return (
    <>
      <p className="mb-1.5 text-soft">Step 2 of 2</p>
      <h1 className="display mb-3">Connect an authenticator.</h1>
      <p className="mb-2 text-soft">Open Apple Passwords, Google Authenticator or a similar app, then scan the code.</p>
      <AuthenticatorForm />
    </>
  );
}

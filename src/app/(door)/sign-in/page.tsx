import { redirect } from "next/navigation";
import { SignInForm } from "@/components/forms";
import { getAccess } from "@/lib/access";

export const metadata = { title: "Sign in" };

export default async function Page() {
  if ((await getAccess()).step === "ok") redirect("/");
  return (
    <>
      <h1 className="display">Your money.</h1>
      <p className="remark mb-6 mt-1">Nobody else’s.</p>
      <SignInForm />
    </>
  );
}

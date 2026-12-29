import { redirect } from "next/navigation";
import { signOut } from "@/app/actions/session";
import { VerifyForm } from "@/components/forms";
import { getAccess } from "@/lib/access";
import { safeNext } from "@/lib/session-rules";

export const metadata = { title: "Enter your code" };

export default async function Page({ searchParams }: PageProps<"/verify">) {
  const { db, step } = await getAccess();
  if (step === "sign-in" || step === "expired") redirect("/sign-in");
  if (step === "no-access") redirect("/no-access");
  if (step === "set-up") redirect("/set-up");
  const { data } = await db.auth.mfa.listFactors();
  const factors = (data?.totp ?? []).map((f, i) => ({ id: f.id, name: `Authenticator ${i + 1}` }));
  return (
    <>
      <h1 className="display mb-3">Enter your code.</h1>
      <p className="mb-6 text-soft">It’s in your authenticator app.</p>
      <VerifyForm next={safeNext((await searchParams).next)} factors={factors} />
      <form action={signOut} className="mt-3"><button className="button button-quiet w-full">Sign out</button></form>
    </>
  );
}

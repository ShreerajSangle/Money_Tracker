import { SignInForm } from "@/components/forms";

export const metadata = { title: "Sign in" };

export default function Page() {
  return (
    <>
      <h1 className="display">Your money.</h1>
      <p className="remark mb-6 mt-1">Nobody else’s.</p>
      <SignInForm />
    </>
  );
}

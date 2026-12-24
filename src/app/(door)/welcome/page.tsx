import { OpenInviteForm } from "@/components/forms";

export const metadata = { title: "Welcome" };

export default function Page() {
  return (
    <>
      <h1 className="display">Come in.</h1>
      <p className="remark mb-3 mt-1">It takes two minutes.</p>
      <p className="text-soft">You’ll choose a password and connect an authenticator app. Have your phone ready.</p>
      <OpenInviteForm />
    </>
  );
}

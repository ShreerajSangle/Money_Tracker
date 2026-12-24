import { signOut } from "@/app/actions/session";

export const metadata = { title: "No access" };

export default function Page() {
  return (
    <>
      <h1 className="display mb-3">You don’t have access.</h1>
      <p className="mb-6 text-soft">Your link may have been replaced, or your access was turned off. Ask the person who invited you for a new link.</p>
      <form action={signOut}><button className="button">Sign out</button></form>
    </>
  );
}

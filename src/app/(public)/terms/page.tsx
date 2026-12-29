import Link from "next/link";
import { Reading } from "@/components/reading";

export const metadata = { title: "Terms", description: "The terms for using Money tracker: who it’s for, what it can’t promise, and why its figures aren’t financial advice." };

export default function Page() {
  return (
    <Reading title="Terms" updated="29 December 2026">
      <p>By signing in, you agree to these.</p>
      <h2>Who it’s for</h2>
      <p>People who were invited, for their own household money. Keep your password and authenticator to yourself, and don’t try to reach anyone else’s records.</p>
      <h2>Not advice</h2>
      <p>Figures such as “safe to spend” come from what you enter and simple sums. They aren’t financial advice, and they aren’t your bank balance. Check with your bank before relying on one.</p>
      <h2>No connection to your bank</h2>
      <p>The site can’t see or move your money. Marking a bill as paid only records it here.</p>
      <h2>What isn’t promised</h2>
      <p>The site is free and offered as it is. It may have mistakes, or be unavailable at times. Download your records now and then if you couldn’t do without them.</p>
      <h2>Leaving</h2>
      <p>You can <Link href="/delete-data">delete your account</Link> at any time. The owner can end someone’s access, for example if they try to reach other people’s records.</p>
      <h2>Your rights</h2>
      <p>Nothing here takes away rights the law gives you.</p>
    </Reading>
  );
}

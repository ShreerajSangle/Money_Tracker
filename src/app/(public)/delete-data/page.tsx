import Link from "next/link";
import { Reading } from "@/components/reading";

export const metadata = { title: "Delete your data", description: "How to delete your Money tracker account and everything in it yourself, what is removed straight away, and what stays in backups." };

export default async function Page({ searchParams }: PageProps<"/delete-data">) {
  if ((await searchParams).done) {
    return (
      <Reading title="Your account is gone.">
        <p className="mt-6">Your records, receipts and sign-in have been deleted. Copies in older backups stay until the site’s owner removes those backups.</p>
        <p><Link href="/contact">Ask about backups</Link></p>
      </Reading>
    );
  }
  return (
    <Reading title="Delete your data">
      <p className="mt-6">You can do this yourself, and it happens straight away.</p>
      <ol>
        <li>Sign in, then open Account.</li>
        <li>Choose “Delete your account”. You may be asked for a new code.</li>
        <li>Download your records first if you want a copy.</li>
        <li>Type delete to confirm.</li>
      </ol>
      <p><Link href="/account/delete" className="button">Delete your account</Link></p>
      <h2>What goes</h2>
      <p>Every record, every receipt, and your sign-in. It can’t be undone, and nobody else’s records are touched.</p>
      <h2>What stays for a while</h2>
      <p>Encrypted backups made before you left still hold a copy, until the site’s owner removes them.</p>
      <h2>If you can’t sign in</h2>
      <p>Ask through <Link href="/contact">Contact</Link>, and the owner can help you get back in or remove your account.</p>
    </Reading>
  );
}

import Link from "next/link";
import { Reading } from "@/components/reading";

export const metadata = { title: "Privacy", description: "What Money tracker keeps about you, who can see it, which services handle it, and how to download or delete it." };

export default function Page() {
  return (
    <Reading title="Privacy" updated="29 December 2026">
      <p>This is a private site for people its owner has invited. It keeps what you enter so it can show it back to you. It has no adverts and no visitor tracking.</p>
      <h2>What is kept</h2>
      <ul>
        <li>Your name, email address, and a scrambled form of your password.</li>
        <li>The money records you add: payments, pay, budgets, bills, goals, debts and savings.</li>
        <li>Receipts, statements and photos of your goals that you choose to add, and what was read from receipts and statements.</li>
        <li>To stop people guessing passwords, a scrambled form of your email and network address each time someone signs in. It’s cleared once it’s a day old.</li>
        <li>When you signed in, downloaded your records, or had your access changed.</li>
      </ul>
      <h2>Who can see it</h2>
      <p>Other people who use the site can’t open your records, and neither can the site’s owner from inside the app. The owner does run the database and its backups, so you are trusting them as well as the software.</p>
      <h2>Services it relies on</h2>
      <ul>
        <li><b>Supabase</b> stores the records, receipts, photos and sign-ins, and emails your invite, or a new link if your access is reset.</li>
        <li><b>Vercel</b> runs the site, and handles technical details of each visit, such as your network address.</li>
        <li><b>Have I Been Pwned</b> checks whether a password you choose is in a known leak. It gets five characters of a scrambled form, never the password.</li>
        <li><b>Groq</b>, an outside AI service, only if you turn on Smart entry. It gets text from your photos and PDFs, sometimes the photo itself, and the names and amounts of payments the app can’t sort. Account shows the full list before you turn it on.</li>
      </ul>
      <h2>How long</h2>
      <p>Until you delete it. You can delete single records, or <Link href="/delete-data">everything at once</Link>. Copies in older backups stay until the owner removes those backups.</p>
      <h2>Your choices</h2>
      <p>You can download your records from Reports, correct them anywhere in the app, and turn Smart entry off in Account. For anything else, see <Link href="/contact">Contact</Link>. If you’re in the EU or UK, you can also complain to your data protection authority.</p>
    </Reading>
  );
}

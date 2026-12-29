import { Reading } from "@/components/reading";

export const metadata = { title: "Cookies", description: "The two kinds of cookie Money tracker uses: one that keeps you signed in and one that remembers light or dark. None for tracking." };

export default function Page() {
  return (
    <Reading title="Cookies" updated="29 December 2026">
      <p>There are two kinds, both needed for something you asked for. None are for adverts or tracking, so there’s no banner to accept.</p>
      <h2>Staying signed in</h2>
      <p>Cookies starting with <code>sb-</code> hold your session. You’re asked for your password and code again after you sign out, or 30 days after your last code. Scripts on the page can’t read them.</p>
      <h2>Light or dark</h2>
      <p>A cookie called <code>theme</code> remembers your choice for a year. It’s only set if you use the switch.</p>
      <h2>Removing them</h2>
      <p>Signing out removes the first kind. Your browser’s settings can remove both.</p>
    </Reading>
  );
}

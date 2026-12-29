import { Reading } from "@/components/reading";
import { env } from "@/lib/env";

export const metadata = { title: "Contact", description: "How to reach the person who runs this Money tracker, for help signing in, questions about your data, or reporting a problem." };

export default function Page() {
  const email = env.contactEmail;
  return (
    <Reading title="Contact">
      {email ? <p className="mt-6">Write to <a href={`mailto:${email}`}>{email}</a>. One person runs this site and will answer you.</p>
        : <p className="mt-6">This site is by invitation, and one person runs it: whoever sent you your link. Reply to them the same way.</p>}
      <h2>If you’re locked out</h2>
      <p>Ask for a new link. It lets you choose a new password and connect an authenticator again. Your records stay as they are.</p>
      <h2>If something looks wrong</h2>
      <p>Say what page you were on and what you expected. Leave out your password, codes and account numbers.</p>
    </Reading>
  );
}

# Money tracker

A private, invite-only place to see where your money goes, what changed, and whether you’re on track.

- **Menu:** Overview, Spending, Budgets, Plan (Bills, Goals, Debts, Accounts) and Reports.
- **Open to anyone:** the front page (`/`, shown from `src/app/(public)/tour`), Privacy, Terms, Cookies, Delete your data and Contact. Everything else needs a sign-in. Read the legal pages yourself before going live: they describe what the code does, and no lawyer has checked them.
- **Signing in:** a password and a code, then not again for 30 days on that device unless you sign out. The limit is in `src/lib/session-rules.ts` and in the database, and both must agree. Admin opens only for the owner’s own email address. Admin, downloads, a new authenticator and deleting an account ask for a code from the last five minutes.

## Connect Supabase

Do this once for a **test** project, then again for the **live** one. Use an EU region.

1. **SQL Editor:** run each file in `supabase/migrations/`, in order.
2. **Authentication settings:**
   - Turn **off** "Allow new users to sign up". Invites still work.
   - Turn **on** authenticator app (TOTP) MFA, for both enrolment and verification.
   - Set the minimum password length to 14.
   - Set the email link expiry to 86400 seconds (24 hours) or less. This also limits invite links.
3. **API keys:** copy `.env.example` to `.env.local` and fill it in. The secret key bypasses every privacy rule, so it belongs only there and in Vercel.
4. **Create yourself:**

   ```bash
   node --env-file=.env.local scripts/owner-link.mjs you@example.com "Your name"
   ```

   Set `OWNER_EMAIL` to the same address in `.env.local` and in Vercel: Admin opens for nobody else, and for nobody at all without it.

   Open the link it prints, choose a password, connect your authenticator, then enter what you already have, your budgets and your pay schedule. If you ever lose every device, run it with `--recover` instead.

## Read photos and suggest budgets (optional)

Put a [Groq](https://console.groq.com) key in `.env.local` and in Vercel as `GROQ_API_KEY`, and `DEFAULT_MODELS=openai/gpt-oss-120b,openai/gpt-oss-20b`. Then turn on Zero Data Retention under Data Controls in Groq. Each person still has to switch on **Smart entry** in Account. Without a key, everything else works, statements included.

## Invites by email

**Send invite** and **Reset access** in Admin have Supabase email the one-time link straight to the person. There is nothing to set up, as long as **Site URL** in **Authentication > URL Configuration** is the live address.

- The email is Supabase's standard one, from "Supabase Auth". Changing how it looks needs your own sender (custom SMTP).
- Supabase sends 2 an hour, and [says](https://supabase.com/docs/guides/auth/auth-smtp) it may refuse people outside your Supabase team. When it doesn't send, Admin shows the link for you to pass on.
- Opening the emailed link uses it up, so an email scanner can too. If someone says it has expired, press **Reset access**.

## Contact address (optional)

Set `CONTACT_EMAIL` in `.env.local` and in Vercel to show an address on the Contact page. Anyone can see it. Without it, the page tells people to ask whoever invited them.

## Back up

Supabase's free plan keeps no backups, so save one yourself, weekly if you can:

```bash
pnpm backup
```

It asks for the secret key and a passphrase, then saves one encrypted file in `Documents/Money tracker backups` and opens it again to check it. It holds everyone's records and receipts. Keep the passphrase in a password manager: without it, nobody can open the file.

To restore, follow "Connect Supabase" steps 1 to 3 for a **new, empty** project, then:

```bash
pnpm backup:restore "path/to/file.backup"
```

It prints your own link to get back in. Supabase never gives out passwords or authenticators, so everyone sets those up again: reset each person's access from Admin, which emails or shows them a new link. A project that already has people in it is refused.

## Run

| Command | What it does |
|---|---|
| `pnpm demo` | Opens the app with made-up money at http://localhost:3100. No Supabase needed, and nothing is kept |
| `pnpm dev` | Runs the app at http://localhost:3000 |
| `pnpm test` | Money, session and database privacy tests |
| `pnpm test:e2e` | Builds the app and walks through login and every money screen in Chrome, against stand-ins for Supabase and Groq. Add `SHOTS=<folder>` to save pictures |
| `pnpm typecheck` / `pnpm lint` | Code checks |

## Limits

They stop guessing and runaway costs. The numbers are in `src/lib/limit-rules.ts`, and the counting is in the database.

| What | Most allowed |
|---|---|
| Wrong passwords | 5 for one email from one connection in 15 minutes, 20 from one connection |
| Wrong codes | 5 for one person in 15 minutes |
| Bad invite links | 10 from one connection in 15 minutes |
| Downloads | 10 for one person in an hour |
| Files | 40 for one person in a day, 200 MB in all |
| Requests to Groq | 100 for one person in a day, 300 for the whole site |

Run a migration before deploying code that needs it: sign-in stays shut when tries can't be counted.

If a key ever gets out, make a new one in Supabase or Groq, put it in Vercel, redeploy, then delete the old one.

## How the money works

- The balance is never stored. It is the sum of `transactions`, so undo always works.
- Safe to spend = balance, less bills set aside, goals still to fund this week, debt payments set aside, and the cushion. The sums are in `src/lib/money/plan.ts`.
- Money someone already had is saved as an opening balance, never as income.
- Salary counts only once it is logged, in the week and month of the day it arrived, whichever account it went into. Paid weekly doesn't mean paid four times a month, so no month is ever estimated.
- A transfer is one record naming both accounts, so undo can't leave half of it. `transactions.bank_cents` is what a record did to the main account.
- Moving money between accounts, paying for others and being paid back change the balance, but are never income or spending.
- A shared cost records only your share as spending. If you paid for everyone, the rest is `lent` until it is `repaid`.
- Each person picks a currency. It changes the sign, never the numbers. Add more in `src/lib/money/format.ts`.
- Budgets run by the calendar month or year, whichever each one is set to.
- Receipts are private files in Supabase Storage, in a folder only their owner can open. The second migration creates it.
- Habits compare with your own usual week, and stay quiet until there are four full weeks. See `src/lib/money/habits.ts`.
- Colours are named after the palette and set once, at the top of `src/app/globals.css`.

## How smart entry works

- Photos, PDFs and statements become drafts. A draft counts nowhere until its owner approves it, and nothing merges or changes a recorded payment without a press.
- Statements (Revolut Excel or CSV, and similar) are read by `src/lib/smart/statement.ts`, never by Groq. Each row gets a fingerprint, so adding a file twice adds nothing.
- The app reads the text of a photo itself (`src/lib/smart/ocr.ts`), so most photos never leave it. When it isn't certain of every price, the photo model in `src/lib/smart/groq.ts` copies the text instead. Then one question to Groq sorts the text into payments. `src/lib/smart/facts.ts` drops any amount, date or item that isn't in that text. The text models are the `DEFAULT_MODELS` setting: the first answers, the next only steps in when it can't. `facts.ts` also marks what must be asked about, whatever the model said: an amount that isn't the written total, money coming in, and words that try to steer the AI.
- Suggestions come from the app's rules, then the person's earlier choices, then Groq. What was suggested and what was confirmed are both kept.
- After 200 approved entries, a small model is trained on the person's own older ones and tested on the newest 30%. It's used only while it does better. Nothing is shared between people.
- Warnings are plain rules in `src/lib/smart/checks.ts`. Report sentences and figures come from `src/lib/money/insights.ts`, never from Groq.

## Rules to keep

- Every money table needs the "own rows" and "cleared only" policies. Copy them from the first migration.
- `src/lib/supabase/admin.ts` must never read a money table. Only `scripts/backup.mjs` does, on your own computer.
- A new table must be added to the list in `scripts/backup.mjs`. A test fails until it is.
- `src/lib/smart/groq.ts` is the only file that talks to Groq, and nothing calls it for someone who has Smart entry off.
- Deleting an account removes that person’s files, then their sign-in, and the database deletes the rest. A new table must reference `members` with `on delete cascade`, and be in the list in `tests/db/privacy.test.ts`. Backups made earlier still hold a copy.
- Never log the contents of a file, a payment or a reply from Groq.
- Every private page and action starts with `requireMember()` or `requireOwner()`. `tests/unit/guards.test.ts` fails if one doesn't, or if a key or a real email address gets into the code.
- A webhook must check the sender's signature before it does anything. There are none yet.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const root = join(import.meta.dirname, "../..");

export async function freshDatabase() {
  const db = new PGlite();
  await db.exec(readFileSync(join(root, "tests/db/supabase-stub.sql"), "utf8"));
  const dir = join(root, "supabase/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  }
  return db;
}

/** A few of every kind of record, for everyone in `members`. */
export const moneySeed = `
  insert into settings (user_id, payday_weekday, pay_anchor) select user_id, 5, '2026-12-18' from members;
  insert into categories (user_id, name) select user_id, 'Food' from members;
  insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on)
    select user_id, 'spending', -450, 'Coffee', id, '2026-12-22' from categories;
  insert into categories (user_id, name) select user_id, 'Fun' from members;
  insert into budget_moves (user_id, period_start, from_category, to_category, amount_cents)
    select a.user_id, '2026-12-01', a.id, b.id, 500 from categories a join categories b on a.user_id = b.user_id and a.name = 'Food' and b.name = 'Fun';
  insert into bills (user_id, name, amount_cents, first_due) select user_id, 'Phone', 2800, '2026-12-23' from members;
  insert into goals (user_id, name, target_cents) select user_id, 'Trip', 90000 from members;
  insert into debts (user_id, name, borrowed_cents, start_cents, payment_cents, first_due) select user_id, 'Card', 50000, 40000, 5000, '2027-01-04' from members;
  insert into transactions (user_id, kind, delta_cents, label, bill_id, due_on, occurred_on)
    select user_id, 'bill', -2800, 'Phone', id, '2026-12-23', '2026-12-22' from bills;
  insert into savings (user_id, name) select user_id, 'Backup' from members;
  insert into transactions (user_id, kind, delta_cents, label, savings_id, occurred_on) select user_id, 'savings', -10000, 'Backup', id, '2026-12-22' from savings;
  insert into transactions (id, user_id, kind, delta_cents, label, total_cents, people, occurred_on)
    select overlay(user_id::text placing '9' from 1)::uuid, user_id, 'spending', -2500, 'Electricity', 10000, 4, '2026-12-22' from members;
  insert into transactions (user_id, kind, delta_cents, label, shared_id, occurred_on)
    select user_id, 'lent', -7500, 'Electricity', id, occurred_on from transactions where people = 4;
  insert into uploads (user_id, name, hash) select user_id, 'shop.jpg', repeat('a', 64) from members;
  insert into drafts (id, user_id, upload_id, source, ref, seen, entry)
    select overlay(user_id::text placing '8' from 1)::uuid, user_id, id, 'photo', 'photo-1', '{}', '{"label":"Shop"}' from uploads;
`;

export type Session = { sub: string; aal: "aal1" | "aal2"; mfaAt?: number; linkAt?: number };
export const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A full session: password plus an authenticator code, entered `offset` seconds from now. */
export const cleared = (sub: string, offset = 0): Session => ({ sub, aal: "aal2", mfaAt: nowSeconds() + offset });

/** A session opened from a one-time link, with an authenticator code since. */
export const joining = (sub: string, offset = 0): Session => ({ ...cleared(sub, offset), linkAt: nowSeconds() + offset });

/** Runs a query exactly as the Supabase API would for this session. */
export function as<T = Record<string, unknown>>(db: PGlite, session: Session | null, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx: Transaction) => {
    const claims = session && {
      sub: session.sub,
      aal: session.aal,
      amr: [
        session.linkAt ? { method: "otp", timestamp: session.linkAt } : { method: "password", timestamp: nowSeconds() },
        ...(session.mfaAt ? [{ method: "totp", timestamp: session.mfaAt }] : []),
      ],
    };
    await tx.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : ""]);
    await tx.exec(`set local role ${session ? "authenticated" : "anon"}`);
    return tx.query<T>(sql, params);
  });
}

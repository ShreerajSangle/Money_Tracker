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

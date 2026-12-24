import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { as, cleared, freshDatabase, joining, nowSeconds, type Session } from "./harness";

const owner = "00000000-0000-4000-8000-000000000001";
const ana = "00000000-0000-4000-8000-000000000002";
const ben = "00000000-0000-4000-8000-000000000003";
const moneyTables = ["settings", "categories", "transactions", "bills", "goals", "debts", "budget_moves"];
const views = ["bank_balance", "linked_totals", "monthly_totals"];
let template: PGlite;
let db: PGlite;

// Building the database is slow, so build it once and give each test its own copy.
beforeAll(async () => {
  template = await freshDatabase();
  await template.exec(`
    insert into auth.users (id) values ('${owner}'), ('${ana}'), ('${ben}');
    insert into members (user_id, display_name, role, status, access_reset_at) values
      ('${owner}', 'Owner', 'owner', 'active', now() - interval '1 day'),
      ('${ana}', 'Ana', 'member', 'active', now() - interval '1 day'),
      ('${ben}', 'Ben', 'member', 'active', now() - interval '1 day');
    insert into settings (user_id, payday_weekday) select user_id, 5 from members;
    insert into categories (user_id, name) select user_id, 'Food' from members;
    insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on)
      select user_id, 'spending', -450, 'Coffee', id, '2026-12-22' from categories;
    insert into categories (user_id, name) select user_id, 'Fun' from members;
    insert into budget_moves (user_id, week_start, from_category, to_category, amount_cents)
      select a.user_id, '2026-12-18', a.id, b.id, 500 from categories a join categories b on a.user_id = b.user_id and a.name = 'Food' and b.name = 'Fun';
    insert into bills (user_id, name, amount_cents, first_due) select user_id, 'Phone', 2800, '2026-12-23' from members;
    insert into goals (user_id, name, target_cents) select user_id, 'Trip', 90000 from members;
    insert into debts (user_id, name, borrowed_cents, start_cents, payment_cents, first_due) select user_id, 'Card', 50000, 40000, 5000, '2027-01-04' from members;
    insert into transactions (user_id, kind, delta_cents, label, bill_id, due_on, occurred_on)
      select user_id, 'bill', -2800, 'Phone', id, '2026-12-23', '2026-12-22' from bills;
  `);
});
beforeEach(async () => {
  db = (await template.clone()) as PGlite;
});
afterEach(() => db.close());

const count = async (session: Session | null, table: string) =>
  (await as<{ n: number }>(db, session, `select count(*)::int n from ${table}`)).rows[0].n;

describe("reading", () => {
  it("shows people only their own rows", async () => {
    for (const table of [...moneyTables, ...views]) {
      const { rows } = await as<{ user_id: string }>(db, cleared(ana), `select user_id from ${table}`);
      expect(new Set(rows.map((r) => r.user_id)), table).toEqual(new Set([ana]));
    }
  });

  it("gives the owner no view of other people’s money", async () => {
    for (const table of [...moneyTables, ...views]) {
      const { rows } = await as<{ user_id: string }>(db, cleared(owner), `select user_id from ${table}`);
      expect(new Set(rows.map((r) => r.user_id)), table).toEqual(new Set([owner]));
    }
  });

  it("shows nothing with a password alone", async () => {
    for (const table of [...moneyTables, ...views]) {
      expect(await count({ sub: ana, aal: "aal1" }, table), table).toBe(0);
      expect(await count({ sub: ana, aal: "aal1", mfaAt: nowSeconds() }, table), table).toBe(0);
      expect(await count({ sub: ana, aal: "aal2" }, table), table).toBe(0);
    }
  });

  it("refuses signed-out visitors everywhere", async () => {
    for (const table of [...moneyTables, ...views, "members", "activity_log"]) {
      await expect(count(null, table), table).rejects.toThrow(/permission denied/);
    }
  });
});

describe("writing", () => {
  it("cannot add, change, delete or give away rows across people", async () => {
    await expect(as(db, cleared(ana), `insert into categories (user_id, name) values ('${ben}', 'X')`)).rejects.toThrow(/row-level security/);
    await expect(as(db, cleared(ana), `update transactions set user_id = '${ben}', category_id = null, bill_id = null`)).rejects.toThrow(/row-level security/);
    for (const table of moneyTables) {
      expect((await as(db, cleared(ana), `delete from ${table} where user_id = '${ben}'`)).affectedRows ?? 0, table).toBe(0);
    }
    const changed = await as(db, cleared(owner), `update transactions set label = 'x' where user_id = '${ben}'`);
    expect(changed.affectedRows ?? 0).toBe(0);
    const { rows } = await db.query(`select label from transactions where user_id = '${ben}' order by label`);
    expect(rows).toEqual([{ label: "Coffee" }, { label: "Phone" }]);
  });

  it("cannot attach a payment to someone else’s category", async () => {
    const { rows } = await db.query<{ id: string }>(`select id from categories where user_id = '${ben}'`);
    await expect(
      as(db, cleared(ana), "insert into transactions (kind, delta_cents, label, category_id, occurred_on) values ('spending', -1, 'x', $1, '2026-12-22')", [rows[0].id]),
    ).rejects.toThrow(/foreign key/);
  });

  it("cannot attach a payment to someone else’s bill, goal or debt", async () => {
    for (const [table, kind] of [["bills", "bill"], ["goals", "goal"], ["debts", "debt"]]) {
      const { rows } = await db.query<{ id: string }>(`select id from ${table} where user_id = '${ben}'`);
      await expect(
        as(db, cleared(ana), `insert into transactions (kind, delta_cents, label, ${kind}_id, occurred_on) values ('${kind}', -1, 'x', $1, '2026-12-22')`, [rows[0].id]),
      ).rejects.toThrow(/foreign key/);
    }
  });

  it("cannot write with a password alone", async () => {
    await expect(as(db, { sub: ana, aal: "aal1" }, "insert into categories (name) values ('X')")).rejects.toThrow(/row-level security/);
  });

  it("lets people record their own spending, and keeps the balance in step", async () => {
    await as(db, cleared(ana), "insert into transactions (kind, delta_cents, label, occurred_on) values ('income', 45000, 'Pay', '2026-12-18')");
    const { rows } = await as(db, cleared(ana), "select balance_cents::int from bank_balance");
    expect(rows).toEqual([{ balance_cents: 45000 - 450 - 2800 }]);
  });
});

describe("money records", () => {
  const run = (sql: string) => as(db, cleared(ana), sql);
  const balance = async () => (await as<{ n: number }>(db, cleared(ana), "select balance_cents::int n from bank_balance")).rows[0].n;

  it("cannot pay the same bill date or confirm the same payday twice", async () => {
    await expect(run("insert into transactions (kind, delta_cents, label, bill_id, due_on, occurred_on) select 'bill', -2800, 'Phone', id, '2026-12-23', '2026-12-23' from bills")).rejects.toThrow(/one_per_bill_date/);
    const pay = "insert into transactions (kind, delta_cents, label, payday_on, occurred_on) values ('income', 45000, 'Pay', '2026-12-18', '2026-12-18')";
    await run(pay);
    await expect(run(pay)).rejects.toThrow(/one_per_payday/);
  });

  it("keeps payments when a bill is deleted, and returns a deleted goal’s money", async () => {
    await run("insert into transactions (kind, delta_cents, label, goal_id, occurred_on) select 'goal', -2000, 'Trip', id, '2026-12-22' from goals");
    expect(await balance()).toBe(-450 - 2800 - 2000);
    await run("delete from bills");
    await run("delete from goals");
    expect(await balance()).toBe(-450 - 2800);
  });

  it("refuses a goal movement without a goal", async () => {
    await expect(run("insert into transactions (kind, delta_cents, label, occurred_on) values ('goal', -1, 'x', '2026-12-22')")).rejects.toThrow(/links_match_kind/);
  });

  it("sets everything up at once, once, and only when cleared", async () => {
    const setUp = `select set_up_money(5::smallint, 45000, 10000, 62000, '2026-12-24', '[{"name":"Food","icon":"utensils","color":"burgundy","limit":8000}]')`;
    await expect(as(db, cleared(ana), setUp)).rejects.toThrow(/duplicate key/);
    await db.exec(`delete from settings where user_id = '${ana}'; delete from transactions where user_id = '${ana}'; delete from categories where user_id = '${ana}'`);
    await expect(as(db, { sub: ana, aal: "aal1" }, setUp)).rejects.toThrow(/row-level security/);
    await as(db, cleared(ana), setUp);
    expect(await balance()).toBe(62000);
    expect((await run("select name, weekly_limit_cents::int from categories")).rows).toEqual([{ name: "Food", weekly_limit_cents: 8000 }]);
  });
});

describe("membership", () => {
  it("cannot be edited by members or the owner through the API", async () => {
    for (const who of [ana, owner]) {
      await expect(as(db, cleared(who), "update members set role = 'owner'")).rejects.toThrow(/permission denied/);
      await expect(as(db, cleared(who), "delete from members")).rejects.toThrow(/permission denied/);
      await expect(as(db, cleared(who), "insert into activity_log (user_id, kind) values (auth.uid(), 'joined')")).rejects.toThrow(/permission denied/);
    }
  });

  it("lists everyone for the owner only, and only after MFA", async () => {
    expect(await count(cleared(owner), "members")).toBe(3);
    expect(await count({ sub: owner, aal: "aal1" }, "members")).toBe(1);
    expect(await count(cleared(ana), "members")).toBe(1);
  });

  it("cuts off a removed person on their next request", async () => {
    const session = cleared(ana);
    expect(await count(session, "transactions")).toBe(2);
    await db.exec(`update members set status = 'removed' where user_id = '${ana}'`);
    expect(await count(session, "transactions")).toBe(0);
    await expect(as(db, session, "select finish_joining()")).rejects.toThrow(/not allowed/);
  });

  it("does not let an older session undo an access reset", async () => {
    const stolen = cleared(ana, -60);
    expect(await count(stolen, "transactions")).toBe(2);
    await db.exec(`update members set status = 'invited', access_reset_at = now() where user_id = '${ana}'`);
    await expect(as(db, stolen, "select finish_joining()")).rejects.toThrow(/not allowed/);
    // A stolen password plus the thief's own new authenticator is not enough either.
    await expect(as(db, cleared(ana, 1), "select finish_joining()")).rejects.toThrow(/not allowed/);
    await expect(as(db, { ...cleared(ana, 1), linkAt: nowSeconds() - 60 }, "select finish_joining()")).rejects.toThrow(/not allowed/);
    await as(db, joining(ana, 1), "select finish_joining()");
    expect(await count(stolen, "transactions")).toBe(0);
    expect(await count(cleared(ana, 1), "transactions")).toBe(2);
  });

  it("cannot finish joining without MFA", async () => {
    await db.exec(`update members set status = 'invited' where user_id = '${ana}'`);
    await expect(as(db, { sub: ana, aal: "aal1", linkAt: nowSeconds() }, "select finish_joining()")).rejects.toThrow(/not allowed/);
    expect(await count(cleared(ana), "transactions")).toBe(0);
  });

  it("ends every session at once, including this one", async () => {
    const session = cleared(ana);
    await as(db, session, "select end_all_sessions()");
    expect(await count(session, "transactions")).toBe(0);
    expect(await count(cleared(ben), "transactions")).toBe(2);
    expect(await count(cleared(ana, 3), "transactions")).toBe(2);
  });

  it("keeps exactly one owner, who cannot be removed", async () => {
    await expect(db.exec(`update members set role = 'owner' where user_id = '${ana}'`)).rejects.toThrow(/single_owner/);
    await expect(db.exec(`update members set status = 'removed' where user_id = '${owner}'`)).rejects.toThrow(/owner_keeps_access/);
  });
});

describe("activity log", () => {
  it("accepts only the listed activities, from cleared people", async () => {
    await as(db, cleared(ana), "select log_activity('signed_in')");
    await expect(as(db, cleared(ana), "select log_activity('removed')")).rejects.toThrow(/not allowed/);
    await expect(as(db, cleared(ana), "select log_activity(null)")).rejects.toThrow(/not allowed/);
    await expect(as(db, { sub: ana, aal: "aal1" }, "select log_activity('signed_in')")).rejects.toThrow(/not allowed/);
    await expect(as(db, null, "select log_activity('signed_in')")).rejects.toThrow(/permission denied/);
    expect(await count(cleared(ben), "activity_log")).toBe(0);
    expect(await count(cleared(owner), "activity_log")).toBe(1);
  });
});

it("protects every table in the public schema", async () => {
  const { rows } = await db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity");
  expect(rows).toEqual([]);
});

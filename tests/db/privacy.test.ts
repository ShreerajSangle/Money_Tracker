import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { as, cleared, freshDatabase, joining, nowSeconds, type Session } from "./harness";

const owner = "00000000-0000-4000-8000-000000000001";
const ana = "00000000-0000-4000-8000-000000000002";
const ben = "00000000-0000-4000-8000-000000000003";
const moneyTables = ["settings", "categories", "transactions", "bills", "goals", "debts", "budget_moves", "savings"];
const views = ["bank_balance", "linked_totals", "monthly_totals", "savings_totals", "owed_to_me"];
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
    insert into storage.objects (bucket_id, name) select 'receipts', user_id || '/a.jpg' from members;
  `);
});
beforeEach(async () => {
  db = (await template.clone()) as PGlite;
});
afterEach(() => db.close());

/** Coffee, phone bill, a transfer to savings, and €100 of electricity paid for four people. */
const START = -450 - 2800 - 10000 - 10000;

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
    await expect(as(db, cleared(ana), `update transactions set user_id = '${ben}', category_id = null, bill_id = null, savings_id = null, shared_id = null, kind = 'adjustment', total_cents = null, people = null, due_on = null`)).rejects.toThrow(/row-level security/);
    for (const table of moneyTables) {
      expect((await as(db, cleared(ana), `delete from ${table} where user_id = '${ben}'`)).affectedRows ?? 0, table).toBe(0);
    }
    const changed = await as(db, cleared(owner), `update transactions set label = 'x' where user_id = '${ben}'`);
    expect(changed.affectedRows ?? 0).toBe(0);
    const { rows } = await db.query(`select label from transactions where user_id = '${ben}' order by label`);
    expect(rows).toEqual(["Backup", "Coffee", "Electricity", "Electricity", "Phone"].map((label) => ({ label })));
  });

  it("cannot attach a payment to someone else’s category", async () => {
    const { rows } = await db.query<{ id: string }>(`select id from categories where user_id = '${ben}'`);
    await expect(
      as(db, cleared(ana), "insert into transactions (kind, delta_cents, label, category_id, occurred_on) values ('spending', -1, 'x', $1, '2026-12-22')", [rows[0].id]),
    ).rejects.toThrow(/foreign key/);
  });

  it("cannot attach a payment to someone else’s bill, goal, debt or savings", async () => {
    for (const [table, kind] of [["bills", "bill"], ["goals", "goal"], ["debts", "debt"], ["savings", "savings"]]) {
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
    expect(rows).toEqual([{ balance_cents: 45000 + START }]);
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
    expect(await balance()).toBe(START - 2000);
    await run("delete from bills");
    await run("delete from goals");
    expect(await balance()).toBe(START);
  });

  it("refuses a goal movement without a goal", async () => {
    await expect(run("insert into transactions (kind, delta_cents, label, occurred_on) values ('goal', -1, 'x', '2026-12-22')")).rejects.toThrow(/links_match_kind/);
  });

  it("sets everything up at once, once, and only when cleared", async () => {
    const setUp = `select set_up_money(5::smallint, 'weekly', '2026-12-18', 45000, 10000, 62000, '2026-12-24', 'Europe/Dublin', 'GBP', '[{"name":"Backup","balance":40000},{"name":"Trips","balance":0}]', '[{"name":"Food","icon":"utensils","color":"burgundy","limit":8000}]')`;
    await expect(as(db, cleared(ana), setUp)).rejects.toThrow(/duplicate key/);
    await db.exec(`delete from settings where user_id = '${ana}'; delete from transactions where user_id = '${ana}'; delete from categories where user_id = '${ana}'; delete from savings where user_id = '${ana}'`);
    await expect(as(db, { sub: ana, aal: "aal1" }, setUp)).rejects.toThrow(/row-level security/);
    await as(db, cleared(ana), setUp);
    expect(await balance()).toBe(62000);
    expect((await run("select name, limit_cents::int, period from categories")).rows).toEqual([{ name: "Food", limit_cents: 8000, period: "monthly" }]);
    expect((await run("select currency from settings")).rows).toEqual([{ currency: "GBP" }]);
    expect((await run("select name, start_cents::int from savings order by created_at")).rows).toEqual([{ name: "Backup", start_cents: 40000 }, { name: "Trips", start_cents: 0 }]);
    // Money someone already had is never income.
    expect((await run("select * from monthly_totals where kind = 'income'")).rows).toEqual([]);
  });
});

describe("savings and shared payments", () => {
  const run = <T = Record<string, unknown>>(sql: string) => as<T>(db, cleared(ana), sql);
  const month = async () => (await run<{ kind: string; n: number }>("select kind, sum(total_cents)::int n from monthly_totals group by kind order by kind")).rows;
  const sum = async (kinds: string) => (await run<{ n: number }>(`select coalesce(sum(delta_cents), 0)::int n from transactions where kind in (${kinds})`)).rows[0].n;
  const electricity = "select id from transactions where people = 4";

  it("never counts transfers, lending or repayments as income or spending", async () => {
    const before = await month();
    expect(before).toEqual([{ kind: "bill", n: -2800 }, { kind: "spending", n: -450 - 2500 }]);
    await run("insert into transactions (kind, delta_cents, label, savings_id, occurred_on) select 'savings', 4000, 'Backup', id, '2026-12-23' from savings");
    await run(`insert into transactions (kind, delta_cents, label, shared_id, occurred_on) select 'repaid', 5000, 'Electricity', id, '2026-12-23' from (${electricity}) p`);
    expect(await month()).toEqual(before);
    expect((await run("select in_cents::int, out_cents::int from savings_totals")).rows).toEqual([{ in_cents: 10000, out_cents: 4000 }]);
    expect((await run("select owed_cents::int from owed_to_me")).rows).toEqual([{ owed_cents: 2500 }]);
  });

  it("saves, changes and undoes a shared payment as one thing", async () => {
    await run("select save_spending(null, 'Shop', 3334, null, '2026-12-23', 10001, 3::smallint, true)");
    expect(await sum("'lent'")).toBe(-7500 - 6667);
    const { rows: [{ id }] } = await run<{ id: string }>("select id from transactions where label = 'Shop' and kind = 'spending'");
    await run(`insert into transactions (kind, delta_cents, label, shared_id, occurred_on) values ('repaid', 3000, 'Shop', '${id}', '2026-12-23')`);
    await expect(run(`select save_spending('${id}', 'Shop', 3334, null, '2026-12-23')`)).rejects.toThrow(/paid back/);
    await run(`select save_spending('${id}', 'Shop', 2000, null, '2026-12-23', 6000, 3::smallint, true)`);
    expect(await sum("'lent'")).toBe(-7500 - 4000);
    await run(`delete from transactions where id = '${id}'`);
    expect(await sum("'lent', 'repaid'")).toBe(-7500);
  });

  it("cannot reach someone else’s savings, shared payments or receipts", async () => {
    const theirs = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0].id;
    const payment = await theirs(`select id from transactions where user_id = '${ben}' and people = 4`);
    for (const who of [ana, owner]) {
      await expect(as(db, cleared(who), "insert into transactions (kind, delta_cents, label, shared_id, occurred_on) values ('repaid', 1, 'x', $1, '2026-12-22')", [payment])).rejects.toThrow(/foreign key/);
      await expect(as(db, cleared(who), "select save_spending($1, 'x', 1, null, '2026-12-22')", [payment])).rejects.toThrow(/not found/);
      await expect(as(db, cleared(who), "insert into bills (name, amount_cents, first_due, savings_id) values ('x', 1, '2026-12-22', $1)", [await theirs(`select id from savings where user_id = '${ben}'`)])).rejects.toThrow(/foreign key/);
      await expect(as(db, cleared(who), `select save_spending(null, 'x', 1, null, '2026-12-22', null, null, false, '${ben}/a.jpg')`)).rejects.toThrow(/own_receipt/);
      expect((await as(db, cleared(who), "select name from storage.objects")).rows).toEqual([{ name: `${who}/a.jpg` }]);
      await expect(as(db, cleared(who), `insert into storage.objects (bucket_id, name) values ('receipts', '${ben}/b.jpg')`)).rejects.toThrow(/row-level security/);
      expect((await as(db, cleared(who), `delete from storage.objects where name like '${ben}%'`)).affectedRows ?? 0).toBe(0);
    }
    expect((await as(db, { sub: ana, aal: "aal1" }, "select name from storage.objects")).rows).toEqual([]);
    expect((await as(db, null, "select name from storage.objects")).rows).toEqual([]);
    await expect(as(db, null, "select save_spending(null, 'x', 1, null, '2026-12-22')")).rejects.toThrow(/permission denied/);
  });

  it("returns transfers to the balance when a savings account is deleted, and keeps its bills", async () => {
    await run("update bills set savings_id = (select id from savings)");
    await run("delete from savings");
    expect(await sum("'savings'")).toBe(0);
    expect((await run("select name, savings_id from bills")).rows).toEqual([{ name: "Phone", savings_id: null }]);
  });

  it("refuses a share bigger than the whole, or a number of people without a total", async () => {
    await expect(run("select save_spending(null, 'x', 200, null, '2026-12-22', 100, 2::smallint)")).rejects.toThrow(/shared_payment/);
    await expect(run("select save_spending(null, 'x', 100, null, '2026-12-22', null, 2::smallint)")).rejects.toThrow(/shared_payment/);
  });
});

describe("accounts", () => {
  const run = <T = Record<string, unknown>>(sql: string) => as<T>(db, cleared(ana), sql);
  const bank = async () => (await run<{ n: number }>("select balance_cents::int n from bank_balance")).rows[0].n;
  const totals = async () => (await run("select s.name, sum(in_cents)::int moved_in, sum(out_cents)::int moved_out, sum(earned_cents)::int earned, sum(corrected_cents)::int corrected from savings_totals t join savings s on s.id = t.savings_id group by s.name order by s.name")).rows;
  const earned = async () => (await run<{ n: number }>("select coalesce(sum(total_cents), 0)::int n from monthly_totals where kind = 'income'")).rows[0].n;
  const id = (name: string) => `(select id from savings where name = '${name}')`;

  it("keeps salary, transfers and corrections apart, in the right account", async () => {
    await run("insert into savings (name) values ('Trips')");
    await run(`insert into transactions (kind, delta_cents, label, to_savings_id, occurred_on) values ('income', 50000, 'Salary', ${id("Backup")}, '2026-12-23')`);
    expect(await bank()).toBe(START);
    expect(await earned()).toBe(50000);
    await run(`insert into transactions (kind, delta_cents, label, savings_id, to_savings_id, occurred_on) values ('savings', 20000, 'x', ${id("Backup")}, ${id("Trips")}, '2026-12-23')`);
    await run(`insert into transactions (kind, delta_cents, label, to_savings_id, occurred_on) values ('adjustment', -150, 'x', ${id("Trips")}, '2026-12-23')`);
    expect(await bank()).toBe(START);
    expect(await earned()).toBe(50000);
    expect(await totals()).toEqual([{ name: "Backup", moved_in: 10000, moved_out: 20000, earned: 50000, corrected: 0 }, { name: "Trips", moved_in: 20000, moved_out: 0, earned: 0, corrected: -150 }]);
    await run("delete from transactions where kind = 'savings' and to_savings_id is not null");
    expect((await totals())[0]).toMatchObject({ moved_in: 10000, moved_out: 0 });
  });

  it("holds large amounts, up to the limit", async () => {
    await run("insert into transactions (kind, delta_cents, label, occurred_on) values ('income', 10000000000, 'Salary', '2026-12-23')");
    await run("select save_spending(null, 'Flat', 2500000000, null, '2026-12-23', 5000000000, 2::smallint)");
    await expect(run("insert into transactions (kind, delta_cents, label, occurred_on) values ('income', 10000000001, 'x', '2026-12-23')")).rejects.toThrow(/check/);
    await expect(run("update savings set start_cents = 10000000001")).rejects.toThrow(/check/);
  });

  it("refuses a transfer to the same account, and a destination on anything else", async () => {
    await expect(run(`insert into transactions (kind, delta_cents, label, savings_id, to_savings_id, occurred_on) values ('savings', 100, 'x', ${id("Backup")}, ${id("Backup")}, '2026-12-23')`)).rejects.toThrow(/savings_destination/);
    await expect(run(`insert into transactions (kind, delta_cents, label, to_savings_id, occurred_on) values ('spending', -100, 'x', ${id("Backup")}, '2026-12-23')`)).rejects.toThrow(/savings_destination/);
    await expect(run("update transactions set bank_cents = 5")).rejects.toThrow(/bank_cents/);
    await expect(run("update settings set currency = 'JPY'")).rejects.toThrow(/currency/);
  });

  it("cannot pay into or move money to someone else’s account", async () => {
    const theirs = (await db.query<{ id: string }>(`select id from savings where user_id = '${ben}'`)).rows[0].id;
    for (const who of [ana, owner]) {
      await expect(as(db, cleared(who), "insert into transactions (kind, delta_cents, label, to_savings_id, occurred_on) values ('income', 1, 'x', $1, '2026-12-22')", [theirs])).rejects.toThrow(/foreign key/);
      await expect(as(db, cleared(who), "insert into transactions (kind, delta_cents, label, savings_id, to_savings_id, occurred_on) select 'savings', 1, 'x', id, $1, '2026-12-22' from savings", [theirs])).rejects.toThrow(/foreign key/);
      expect((await as(db, cleared(who), "update savings set start_cents = 1 where id = $1", [theirs])).affectedRows ?? 0).toBe(0);
    }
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
    expect(await count(session, "transactions")).toBe(5);
    await db.exec(`update members set status = 'removed' where user_id = '${ana}'`);
    expect(await count(session, "transactions")).toBe(0);
    await expect(as(db, session, "select finish_joining()")).rejects.toThrow(/not allowed/);
  });

  it("does not let an older session undo an access reset", async () => {
    const stolen = cleared(ana, -60);
    expect(await count(stolen, "transactions")).toBe(5);
    await db.exec(`update members set status = 'invited', access_reset_at = now() where user_id = '${ana}'`);
    await expect(as(db, stolen, "select finish_joining()")).rejects.toThrow(/not allowed/);
    // A stolen password plus the thief's own new authenticator is not enough either.
    await expect(as(db, cleared(ana, 1), "select finish_joining()")).rejects.toThrow(/not allowed/);
    await expect(as(db, { ...cleared(ana, 1), linkAt: nowSeconds() - 60 }, "select finish_joining()")).rejects.toThrow(/not allowed/);
    await as(db, joining(ana, 1), "select finish_joining()");
    expect(await count(stolen, "transactions")).toBe(0);
    expect(await count(cleared(ana, 1), "transactions")).toBe(5);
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
    expect(await count(cleared(ben), "transactions")).toBe(5);
    expect(await count(cleared(ana, 3), "transactions")).toBe(5);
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

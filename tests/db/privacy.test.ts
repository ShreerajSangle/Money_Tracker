import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SESSION_DAYS } from "@/lib/session-rules";
import { as, cleared, freshDatabase, joining, moneySeed, nowSeconds, type Session } from "./harness";

const owner = "00000000-0000-4000-8000-000000000001";
const ana = "00000000-0000-4000-8000-000000000002";
const ben = "00000000-0000-4000-8000-000000000003";
const moneyTables = ["settings", "categories", "transactions", "bills", "goals", "debts", "budget_moves", "savings", "uploads", "drafts"];
const views = ["bank_balance", "linked_totals", "monthly_totals", "savings_totals", "owed_to_me"];
let template: PGlite;
let db: PGlite;

// Building the database is slow, so build it once and give each test its own copy.
beforeAll(async () => {
  template = await freshDatabase();
  await template.exec(`
    insert into auth.users (id, email) values ('${owner}', 'Owner@example.com'), ('${ana}', 'ana@example.com'), ('${ben}', 'ben@example.com');
    select set_owner_email('owner@example.com');
    insert into members (user_id, display_name, role, status, access_reset_at) values
      ('${owner}', 'Owner', 'owner', 'active', now() - interval '1 day'),
      ('${ana}', 'Ana', 'member', 'active', now() - interval '1 day'),
      ('${ben}', 'Ben', 'member', 'active', now() - interval '1 day');
    ${moneySeed}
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

  it("keeps a goal’s picture in the person’s own folder", async () => {
    await as(db, cleared(ana), `update goals set picture_path = '${ana}/lisbon.jpg'`);
    await expect(as(db, cleared(ana), `update goals set picture_path = '${ben}/lisbon.jpg'`)).rejects.toThrow(/own_picture/);
    await as(db, cleared(owner), "update goals set picture_path = null");
    const { rows } = await as<{ picture_path: string }>(db, cleared(ana), "select picture_path from goals");
    expect(rows).toEqual([{ picture_path: `${ana}/lisbon.jpg` }]);
  });

  it("shows nothing with a password alone", async () => {
    for (const table of [...moneyTables, ...views]) {
      expect(await count({ sub: ana, aal: "aal1" }, table), table).toBe(0);
      expect(await count({ sub: ana, aal: "aal1", mfaAt: nowSeconds() }, table), table).toBe(0);
      expect(await count({ sub: ana, aal: "aal2" }, table), table).toBe(0);
    }
  });

  it("keeps a code good for 30 days, and shows nothing after that", async () => {
    await db.exec("update members set access_reset_at = now() - interval '90 days'");
    for (const table of [...moneyTables, ...views]) {
      expect(await count(cleared(ana, -(SESSION_DAYS - 1) * 86400), table), table).toBeGreaterThan(0);
      expect(await count(cleared(ana, -(SESSION_DAYS + 1) * 86400), table), table).toBe(0);
    }
    await expect(as(db, cleared(ana, -(SESSION_DAYS + 1) * 86400), "insert into categories (name) values ('X')")).rejects.toThrow(/row-level security/);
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

describe("drafts", () => {
  const run = <T = Record<string, unknown>>(sql: string, params?: unknown[], who = ana) => as<T>(db, cleared(who), sql, params);
  const draftOf = (who: string) => `8${who.slice(1)}`;
  const everything = async (who = ana) => (await run("select (select jsonb_agg(b) from bank_balance b) bank, (select jsonb_agg(m order by m::text) from monthly_totals m) months, (select jsonb_agg(s) from savings_totals s) savings, (select jsonb_agg(o) from owed_to_me o) owed", [], who)).rows;
  const spent = async () => (await run("select c.name, m.total_cents::int n from monthly_totals m left join categories c on c.id = m.category_id where kind = 'spending' order by c.name")).rows;
  const record = (rows: object[], { who = ana, draft = draftOf(who), budgets = [] as object[], bill = undefined as object | undefined } = {}) =>
    run("select record_drafts($1, $2)", [JSON.stringify(budgets), JSON.stringify([{ draft, entry: { label: "Shop" }, rows, bill }])], who);
  const shop = (id = "70000000-0000-4000-8000-000000000001") => ({ id, kind: "spending", delta_cents: -5200, label: "Shop", occurred_on: "2026-12-23" });

  it("count nowhere until approved, and once however often that is pressed", async () => {
    const before = await everything();
    await run(`insert into drafts (source, ref, seen, entry) values ('statement', 'row-1', '{"cents": 99900}', '{"cents": 99900, "kind": "spending"}')`);
    expect(await everything()).toEqual(before);
    const tries = await Promise.allSettled([record([shop()]), record([shop("70000000-0000-4000-8000-000000000002")])]);
    expect(tries.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await run("select count(*)::int n from transactions where label = 'Shop'")).rows).toEqual([{ n: 1 }]);
    await expect(run("insert into drafts (source, ref, seen, entry) values ('statement', 'row-1', '{}', '{}')")).rejects.toThrow(/duplicate key/);
  });

  it("save a payment, a new budget and what it lent together, or nothing at all", async () => {
    const budget = "60000000-0000-4000-8000-000000000001", id = shop().id;
    const lent = { id: "70000000-0000-4000-8000-000000000003", kind: "lent", delta_cents: -7500, label: "Power", shared_id: id, occurred_on: "2026-12-23" };
    const power = { ...shop(), delta_cents: -2500, category_id: budget, total_cents: 10000, people: 4 };
    const budgets = [{ id: budget, name: "Utilities", icon: "zap", color: "sage", position: 9 }];
    await expect(record([power, { ...lent, delta_cents: 7500 }], { budgets })).rejects.toThrow(/sign_matches_kind/);
    expect((await run("select 1 from categories where name = 'Utilities'")).rows).toEqual([]);
    expect((await run("select status from drafts")).rows).toEqual([{ status: "pending" }]);
    await record([power, lent], { budgets });
    expect((await run("select owed_cents::int n from owed_to_me where label = 'Shop'")).rows).toEqual([{ n: 7500 }]);
    expect((await run("select status, payment_id from drafts")).rows).toEqual([{ status: "added", payment_id: id }]);
  });

  it("add an unpaid bill without touching the balance", async () => {
    const before = await everything();
    await record([], { bill: { id: "50000000-0000-4000-8000-000000000001", name: "Boiler", icon: "zap", color: "sage", amount_cents: 9000, pays_all: false, cadence: "once", first_due: "2027-01-15" } });
    expect(await everything()).toEqual(before);
    expect((await run("select name, cadence from bills order by name")).rows).toEqual([{ name: "Boiler", cadence: "once" }, { name: "Phone", cadence: "monthly" }]);
  });

  it("link to a payment without changing its amount, day or kind", async () => {
    const coffee = async () => (await run<{ id: string }>("select id, kind, delta_cents::int, label, occurred_on::text, receipt_path, items, parts, category_id from transactions where label = 'Coffee'")).rows[0];
    const was = await coffee(), before = await everything();
    await run("select link_draft($1, $2, $3, $4, null)", [draftOf(ana), was.id, `${ana}/a.jpg`, '[{"name":"Flat white","cents":450}]']);
    expect(await coffee()).toEqual({ ...was, receipt_path: `${ana}/a.jpg`, items: [{ name: "Flat white", cents: 450 }] });
    expect(await everything()).toEqual(before);
    await expect(run("select link_draft($1, $2, null, null, null)", [draftOf(ana), was.id])).rejects.toThrow(/already decided/);
  });

  it("cannot be read, approved, linked or attached by anyone else, the owner included", async () => {
    const theirs = (await db.query<{ id: string }>(`select id from transactions where user_id = '${ben}' and label = 'Coffee'`)).rows[0].id;
    for (const who of [ana, owner]) {
      await expect(record([shop()], { who, draft: draftOf(ben) })).rejects.toThrow(/already decided/);
      await expect(run("select link_draft($1, $2, null, null, null)", [draftOf(ben), theirs], who)).rejects.toThrow(/already decided/);
      await expect(run("select link_draft($1, $2, null, null, null)", [draftOf(who), theirs], who)).rejects.toThrow(/foreign key/);
      await expect(run(`insert into drafts (source, seen, entry, upload_id) select 'photo', '{}', '{}', $1`, [(await db.query<{ id: string }>(`select id from uploads where user_id = '${ben}'`)).rows[0].id], who)).rejects.toThrow(/foreign key/);
      await expect(run(`insert into uploads (name, hash, path) values ('x', repeat('b', 64), '${ben}/a.jpg')`, [], who)).rejects.toThrow(/check/);
    }
    await expect(as(db, { sub: ana, aal: "aal1" }, "select record_drafts('[]', $1)", [JSON.stringify([{ draft: draftOf(ana), entry: {}, rows: [] }])])).rejects.toThrow(/already decided/);
    await expect(as(db, null, "select record_drafts('[]', '[]')")).rejects.toThrow(/permission denied/);
    await expect(as(db, null, "select link_draft(null, null, null, null, null)")).rejects.toThrow(/permission denied/);
  });

  it("count a split payment in each budget, and take a refund off its own", async () => {
    const ids = Object.fromEntries((await run<{ name: string; id: string }>("select name, id from categories")).rows.map((c) => [c.name, c.id]));
    const pieces = (a: number, b: number) => JSON.stringify([{ category_id: ids.Food, cents: a }, { category_id: ids.Fun, cents: b }]);
    const save = (parts: string) => run("select save_spending(null, 'Tesco', 5200, null, '2026-12-23', pieces => $1)", [parts]);
    for (const wrong of [pieces(4000, 1100), pieces(5300, -100), "[]", "{}", JSON.stringify([{ category_id: ids.Food, cents: 5200 }])]) await expect(save(wrong)).rejects.toThrow(/parts_add_up|array/);
    await save(pieces(4000, 1200));
    expect(await spent()).toEqual([{ name: "Food", n: -4450 }, { name: "Fun", n: -1200 }, { name: null, n: -2500 }]);
    await run("insert into transactions (kind, delta_cents, label, category_id, occurred_on) values ('refund', 1000, 'Tesco', $1, '2026-12-23')", [ids.Food]);
    expect((await spent())[0]).toEqual({ name: "Food", n: -3450 });
    expect((await run("select 1 from monthly_totals where kind in ('income', 'refund')")).rows).toEqual([]);
    expect((await run("select label from transactions where filed_under ilike $1", [`%${ids.Fun}%`])).rows).toEqual([{ label: "Tesco" }]);
    // A deleted budget leaves its part counted, without a budget.
    await run("delete from categories where name = 'Fun'");
    expect(await spent()).toEqual([{ name: "Food", n: -3450 }, { name: null, n: -3700 }]);
  });

  it("accept a share typed by hand, with no number of people", async () => {
    await run("select save_spending(null, 'Power', 3000, null, '2026-12-23', 10000, null, true)");
    expect((await run("select people, total_cents::int, owed_cents::int from owed_to_me where label = 'Power'")).rows).toEqual([{ people: null, total_cents: 10000, owed_cents: 7000 }]);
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

describe("admin", () => {
  const seesEveryone = async () => (await count(cleared(owner), "members")) === 3;

  it("belongs to one email address, whatever the role says", async () => {
    expect(await seesEveryone()).toBe(true);
    await db.exec(`update auth.users set email = 'someone.else@example.com' where id = '${owner}'`);
    expect(await seesEveryone()).toBe(false);
    // The right address without the role is no use either.
    await db.exec(`update auth.users set email = null where id = '${owner}'; update auth.users set email = 'owner@example.com' where id = '${ana}'`);
    expect(await count(cleared(ana), "members")).toBe(1);
  });

  it("is closed to everyone when no address is set", async () => {
    await db.exec("delete from private.owner");
    expect(await seesEveryone()).toBe(false);
    expect(await count(cleared(owner), "transactions")).toBe(5); // their own money still opens
  });

  it("can’t be claimed by anyone signed in, or read by them", async () => {
    for (const who of [cleared(ana), cleared(owner), null]) {
      await expect(as(db, who, "select set_owner_email('ana@example.com')")).rejects.toThrow(/permission denied/);
      await expect(as(db, who, "select * from private.owner")).rejects.toThrow(/permission denied/);
    }
    await expect(db.exec("insert into private.owner (email) values ('ana@example.com')")).rejects.toThrow(/duplicate key/);
  });

  it("takes the address of whoever is already the owner when this is first added", async () => {
    // Runs the same statement as the migration, which is where no address may be written down.
    const sql = readFileSync(join(import.meta.dirname, "../../supabase/migrations/20261230000200_admin_and_limits.sql"), "utf8").match(/^insert into private\.owner[\s\S]*?;/m)![0];
    await db.exec(`delete from private.owner; ${sql}`);
    expect((await db.query("select email from private.owner")).rows).toEqual([{ email: "owner@example.com" }]);
  });
});

describe("limits", () => {
  const server = <T,>(sql: string, params: unknown[] = []) => db.transaction(async (tx) => { await tx.exec("set local role service_role"); return (await tx.query<{ said: T }>(sql, params)).rows[0].said; });
  const turn = (kind: string, keys: string[], most: number[], seconds = 900) => server<number>("select take_turn($1, $2, $3, $4) as said", [kind, keys.map(hash), most, seconds]);
  const back = (kind: string, keys: string[]) => server("select give_back($1, $2) as said", [kind, keys.map(hash)]);
  const hash = (who: string) => who.padEnd(64, "0").replace(/[^0-9a-f]/g, "a");
  const later = (interval: string) => db.exec(`update private.tries set started_at = started_at - interval '${interval}', stopped_at = stopped_at - interval '${interval}'`);

  it("stop at the number, say how long to wait, and start afresh afterwards", async () => {
    for (let i = 0; i < 5; i++) expect(await turn("password", ["b1", "c1"], [5, 20])).toBe(0);
    const wait = await turn("password", ["b1", "c1"], [5, 20]);
    expect(wait).toBeGreaterThan(890); expect(wait).toBeLessThanOrEqual(900);
    expect(await turn("password", ["b2", "c1"], [5, 20])).toBe(0); // another email, same connection
    expect(await turn("password", ["b1", "c1"], [5, 20])).toBeGreaterThan(0);
    await later("16 minutes");
    expect(await turn("password", ["b1", "c1"], [5, 20])).toBe(0);
  });

  it("don’t let a stranger lock someone out from another connection", async () => {
    for (let i = 0; i < 9; i++) await turn("password", ["e1 stranger", "c1"], [5, 20]);
    expect(await turn("password", ["e1 home", "c2"], [5, 20])).toBe(0);
  });

  it("stop one connection trying many emails, and a refusal uses nothing up", async () => {
    for (let i = 0; i < 20; i++) expect(await turn("password", [`d${i}`, "c1"], [5, 20])).toBe(0);
    for (let i = 0; i < 9; i++) expect(await turn("password", ["f1", "c1"], [5, 20])).toBeGreaterThan(0);
    expect(await turn("password", ["f1", "c2"], [5, 20])).toBe(0);
    expect((await db.query("select used from private.tries where key = $1", [hash("f1")])).rows).toEqual([{ used: 1 }]);
  });

  it("hand a turn back when it wasn’t a wrong guess, and never below nothing", async () => {
    for (let i = 0; i < 12; i++) { expect(await turn("code", ["a1"], [5])).toBe(0); await back("code", ["a1"]); }
    await back("code", ["a1"]); await back("code", ["a1"]);
    for (let i = 0; i < 5; i++) expect(await turn("code", ["a1"], [5])).toBe(0);
    expect(await turn("code", ["a1"], [5])).toBeGreaterThan(0);
  });

  it("forget everything after a day", async () => {
    await turn("password", ["b1", "c1"], [5, 20]); await later("25 hours"); await turn("link", ["c9"], [10]);
    expect((await db.query("select kind from private.tries")).rows).toEqual([{ kind: "link" }]);
  });

  it("keep only scrambled forms", async () => {
    await expect(server("select take_turn('password', '{ana@example.com}', '{5}', 900) as said")).rejects.toThrow(/check constraint/);
  });

  it("are out of reach of everyone but the server", async () => {
    for (const who of [cleared(ana), cleared(owner), null]) {
      await expect(as(db, who, `select take_turn('code', '{${hash("a1")}}', '{5}', 900)`)).rejects.toThrow(/permission denied/);
      await expect(as(db, who, `select give_back('code', '{${hash("a1")}}')`)).rejects.toThrow(/permission denied/);
      await expect(as(db, who, "select * from private.tries")).rejects.toThrow(/permission denied/);
    }
  });

  it("tell the owner how often someone was stopped, and nobody else", async () => {
    for (let i = 0; i < 8; i++) await turn("password", ["b1", "c1"], [5, 20]);
    for (let i = 0; i < 7; i++) await turn("ai", ["b1"], [5]);
    const seen = async (who: Session | null) => (await as<{ said: { kind: string; times: number }[] }>(db, who, "select stopped_tries() as said")).rows[0].said;
    expect((await seen(cleared(owner))).map(({ kind, times }) => [kind, times])).toEqual([["password", 3]]); // using up the AI isn't an attack
    expect(await seen(cleared(ana))).toEqual([]);
    expect(await seen({ sub: owner, aal: "aal1" })).toEqual([]);
    await expect(seen(null)).rejects.toThrow(/permission denied/);
  });

  it("add up only the person’s own files", async () => {
    await db.exec(`update storage.objects set metadata = '{"size": 1000}'; insert into storage.objects (bucket_id, name, metadata) values ('receipts', '${ana}/b.pdf', '{"size": 234}'), ('receipts', '${ana}/c.jpg', null)`);
    const kept = async (who: string) => Number((await as<{ said: number }>(db, cleared(who), "select stored_bytes() as said")).rows[0].said);
    expect([await kept(ana), await kept(ben)]).toEqual([1234, 1000]);
    await expect(as(db, null, "select stored_bytes()")).rejects.toThrow(/permission denied/);
  });
});

describe("many at once", () => {
  const draftOf = (who: string) => `8${who.slice(1)}`;
  const uploadOf = async (who: string) => (await db.query<{ id: string }>("select id from uploads where user_id = $1", [who])).rows[0].id;
  const release = async (session: Session, files: string[]) => (await as<{ said: string[] }>(db, session, "select release_files($1) as said", [files])).rows[0].said;

  it("changes only what each entry names, and only the person’s own waiting drafts", async () => {
    const change = (session: Session, changes: object[], asking = false) => as<{ n: number }>(db, session, "select change_drafts($1, $2) as n", [JSON.stringify(changes), asking]).then((r) => r.rows[0].n);
    expect(await change(cleared(ana), [{ id: draftOf(ana), dismissed: ["day"] }, { id: draftOf(ben), dismissed: ["day"] }])).toBe(1);
    const { rows } = await db.query<{ user_id: string; dismissed: string[]; entry: object }>("select user_id, dismissed, entry from drafts order by user_id");
    expect(rows.map((r) => r.dismissed)).toEqual([[], ["day"], []]);
    expect(rows.every((r) => (r.entry as { label: string }).label === "Shop")).toBe(true);
    expect(await change(cleared(owner), [{ id: draftOf(owner), discard: true }, { id: draftOf(ben), discard: true }])).toBe(1);
    expect((await db.query("select user_id from drafts where status = 'dismissed' and decided_at is not null")).rows).toEqual([{ user_id: owner }]);
    // An answer that arrives late never overwrites what someone has settled themselves.
    expect(await change(cleared(ana), [{ id: draftOf(ana), entry: { label: "Late" } }], true)).toBe(0);
    await db.query("update drafts set status = 'dismissed', decided_at = now() where user_id = $1", [ben]);
    expect(await change(cleared(ben), [{ id: draftOf(ben), entry: { label: "Late" } }])).toBe(0);
    expect(await change({ sub: ana, aal: "aal1" }, [{ id: draftOf(ana), entry: { label: "X" } }])).toBe(0);
    await expect(as(db, null, "select change_drafts('[]')")).rejects.toThrow(/permission denied/);
  });

  it("lets go of a photo only when nothing waiting and no payment needs it", async () => {
    const mine = await uploadOf(ana), theirs = await uploadOf(ben);
    await db.exec("update uploads set path = user_id || '/shop.jpg'");
    expect(await release(cleared(ana), [mine, theirs])).toEqual([]); // still waiting for review
    await db.exec("update drafts set status = 'dismissed', decided_at = now()");
    expect(await release(cleared(ana), [mine, theirs])).toEqual([`${ana}/shop.jpg`]);
    expect(await release(cleared(ana), [mine])).toEqual([]); // once
    await db.query("update transactions set receipt_path = user_id || '/shop.jpg' where user_id = $1 and label = 'Coffee'", [ben]);
    expect(await release(cleared(ben), [theirs])).toEqual([]); // the payment keeps the file, and the upload no longer points at it
    expect((await db.query("select 1 from uploads where path is not null and user_id in ($1, $2)", [ana, ben])).rows).toEqual([]);
    await expect(as(db, null, "select release_files('{}')")).rejects.toThrow(/permission denied/);
  });

  it("counts payments refiled after approving, for one person", async () => {
    const refiled = async (who: string) => (await as<{ n: number }>(db, cleared(who), "select refiled_payments() as n")).rows[0].n;
    await db.exec(`update drafts d set status = 'added', decided_at = now(), guess = '{}', payment_id = t.id, entry = jsonb_build_object('kind', 'spending', 'category', t.category_id, 'parts', null)
      from transactions t where t.user_id = d.user_id and t.label = 'Coffee'`);
    expect(await refiled(ana)).toBe(0);
    await db.exec(`update transactions t set category_id = c.id from categories c where c.user_id = t.user_id and c.name = 'Fun' and t.label = 'Coffee' and t.user_id = '${ana}'`);
    expect([await refiled(ana), await refiled(ben)]).toEqual([1, 0]);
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

it("protects every table, and gives strangers nothing", async () => {
  const { rows } = await db.query("select relname from pg_class where relnamespace in ('public'::regnamespace, 'private'::regnamespace) and relkind = 'r' and not relrowsecurity");
  expect(rows).toEqual([]);
  const bare = await db.query("select c.relname from pg_class c where relnamespace = 'public'::regnamespace and relkind = 'r' and not exists (select 1 from pg_policy p where p.polrelid = c.oid)");
  expect(bare.rows).toEqual([]);
  // Views run as whoever asks, so they can't be a way round the rules.
  const views = await db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v' and not coalesce('security_invoker=true' = any (reloptions), false)");
  expect(views.rows).toEqual([]);
  const open = await db.query(`select relname as name from pg_class where relnamespace in ('public'::regnamespace, 'private'::regnamespace) and relkind in ('r', 'v') and has_table_privilege('anon', oid, 'select, insert, update, delete')
    union all select proname from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosecdef and has_function_privilege('anon', oid, 'execute')`);
  expect(open.rows).toEqual([]);
});

describe("deleting an account", () => {
  it("takes every record of that person and nothing of anyone else’s", async () => {
    const left = async (who: string) => Object.fromEntries(await Promise.all([...moneyTables, "members", "activity_log"].map(async (t) => [t, (await db.query<{ n: number }>(`select count(*)::int n from ${t} where user_id = '${who}'`)).rows[0].n])));
    await db.exec(`insert into activity_log (user_id, kind) values ('${ana}', 'signed_in'), ('${ben}', 'signed_in')`);
    const before = await left(ben);
    expect(Object.values<number>(await left(ana)).every((n) => n > 0)).toBe(true); // so an empty table can’t pass for a deleted one
    await db.exec(`delete from auth.users where id = '${ana}'`);
    expect(new Set(Object.values(await left(ana)))).toEqual(new Set([0]));
    expect(await left(ben)).toEqual(before);
  });
});

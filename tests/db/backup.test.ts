import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seal, tables, unseal } from "../../scripts/backup.mjs";
import { startFakeSupabase } from "../e2e/fake-supabase.mjs";
import { moneySeed } from "./harness";

type Fake = Awaited<ReturnType<typeof startFakeSupabase>>;
const [from, to] = [54391, 54392], secret = "sb_secret_for_tests", passphrase = "three quiet otters";
const photo = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x80, 0xfe, 0x0a]);
const folder = mkdtempSync(join(tmpdir(), "money-backup-"));
let live: Fake, empty: Fake, file: string, said: string;

const run = (port: number, args: string[], phrase = passphrase, key = secret) => new Promise<{ code: number; out: string }>((done) =>
  execFile("node", ["scripts/backup.mjs", ...args], { env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${port}`, SITE_URL: "https://money.test", SUPABASE_SECRET_KEY: key, BACKUP_PASSPHRASE: phrase } },
    (error, stdout, stderr) => done({ code: error ? 1 : 0, out: stdout + stderr })));
const all = async (fake: Fake, table: string) =>
  (await fake.db.query<{ list: Record<string, unknown>[] }>(`select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]') list from public.${table} t`)).rows[0].list;
const total = async (fake: Fake, sql: string) => (await fake.db.query(sql)).rows;

beforeAll(async () => {
  const people = [["Owner", "owner"], ["Ana", "member"], ["Ben", "member"]].map(([name, role]) => ({ name, role, email: `${name.toLowerCase()}@example.com`, password: "not kept anywhere" }));
  [live, empty] = await Promise.all([startFakeSupabase(from, secret, { code: "123456", people }), startFakeSupabase(to, secret, undefined)]);
  await live.db.exec(moneySeed);
  await live.db.exec(`
    update members set status = 'removed' where display_name = 'Ben';
    insert into activity_log (user_id, kind) select user_id, 'joined' from members;
    update transactions set receipt_path = user_id || '/coffee.jpg' where label = 'Coffee';
    insert into categories (user_id, name) select user_id, 'Home' from members;
    insert into transactions (user_id, kind, delta_cents, label, occurred_on, parts, items) select a.user_id, 'spending', -900, 'Two budgets', '2026-12-23',
      jsonb_build_array(jsonb_build_object('category_id', a.id, 'cents', 500), jsonb_build_object('category_id', b.id, 'cents', 400)), '[{"name":"Soap","cents":400}]' from categories a join categories b using (user_id) where a.name = 'Food' and b.name = 'Home';
    update uploads set path = user_id || '/waiting.jpg';
    update goals set picture_path = user_id || '/lisbon.jpg';
    update drafts d set status = 'linked', decided_at = now(), payment_id = t.id, dismissed = '{unusual}' from transactions t where t.user_id = d.user_id and t.label = 'Coffee';
    insert into transactions (user_id, kind, delta_cents, label, to_savings_id, occurred_on) select user_id, 'income', 50000, 'Pay into savings', id, '2026-12-23' from savings;
    insert into transactions (user_id, kind, delta_cents, label, occurred_on)
      select user_id, 'spending', -n, 'Zoë’s café €' || n, '2026-12-20' from members, generate_series(1, 700) n;`); // more than one page of rows
  await live.db.query("insert into storage.objects (bucket_id, name, content, mime) select 'receipts', receipt_path, $1::bytea, 'image/jpeg' from transactions where receipt_path is not null union all select 'receipts', path, $1::bytea, 'image/jpeg' from uploads union all select 'receipts', picture_path, $1::bytea, 'image/jpeg' from goals", [photo]);
  said = (await run(from, ["save", folder])).out;
  file = join(folder, readdirSync(folder)[0] ?? "none");
}, 60_000);
afterAll(async () => { await Promise.all([live.close(), empty.close()]); rmSync(folder, { recursive: true }); });

describe("backup", () => {
  it("covers every table, so a new one can't be forgotten", async () => {
    const { rows } = await live.db.query<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public'");
    expect([...tables].sort()).toEqual(rows.map((r) => r.tablename).sort());
  });

  it("saves one file only this computer's user can open, with nothing readable inside", () => {
    expect(said).toMatch(/Saved 3 people, 21\d\d transactions, 9 receipts\.\nOpened it again to check: everything matches/);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const raw = readFileSync(file).toString("latin1");
    for (const word of ["Coffee", "example.com", "Owner", "transactions", passphrase, secret]) expect(raw).not.toContain(word);
  });

  it("won't open with the wrong passphrase, or once damaged, and restores nothing", async () => {
    expect((await run(to, ["restore", file], "three quiet otter")).out).toContain("Wrong passphrase");
    const bytes = readFileSync(file); bytes[bytes.length - 9] ^= 1;
    const damaged = join(folder, "damaged"); writeFileSync(damaged, bytes);
    expect((await run(to, ["restore", damaged])).out).toContain("Wrong passphrase, or the file is damaged");
    expect(await all(empty, "members")).toEqual([]);
  });

  it("refuses a short passphrase, and a wrong key", async () => {
    expect(await run(from, ["save", folder], "short")).toMatchObject({ code: 1, out: expect.stringContaining("14 characters") });
    expect((await run(from, ["save", folder], passphrase, "sb_secret_wrong")).code).toBe(1);
    expect(readdirSync(folder).filter((f) => f.endsWith(".backup"))).toHaveLength(1);
  });

  it("never restores over a project that has people in it", async () => {
    const before = await all(live, "transactions");
    expect(await run(from, ["restore", file])).toMatchObject({ code: 1, out: expect.stringContaining("already has people") });
    expect(await all(live, "transactions")).toEqual(before);
  });

  it("clears up after a restore that fails halfway, so it can be tried again", async () => {
    await empty.db.exec("alter table bills add constraint broken check (name <> 'Phone')");
    expect((await run(to, ["restore", file])).code).toBe(1);
    for (const table of tables) expect(await all(empty, table), table).toEqual([]);
    expect(await total(empty, "select 1 from auth.users")).toEqual([]);
    await empty.db.exec("alter table bills drop constraint broken");
  });

  it("restores a backup made before smart entry", async () => {
    const copy = unseal(readFileSync(file), passphrase), old = join(folder, "old");
    delete copy.rows.uploads; delete copy.rows.drafts; copy.receipts = {};
    for (const row of copy.rows.transactions) for (const added of ["parts", "items", "dismissed"]) delete row[added];
    writeFileSync(old, seal(copy, passphrase));
    const fresh = await startFakeSupabase(54393, secret, undefined);
    try {
      expect(await run(54393, ["restore", old])).toMatchObject({ code: 0, out: expect.stringContaining("Restored 3 people") });
      expect(await all(fresh, "bank_balance")).toEqual(await all(live, "bank_balance"));
    } finally { await fresh.close(); }
  }, 40_000);

  it("puts every record, total and receipt back exactly", async () => {
    const { code, out } = await run(to, ["restore", file]);
    expect(out).toMatch(/Restored 3 people[\s\S]*https:\/\/money\.test\/welcome#recovery\.\w{20,}/);
    expect(code).toBe(0);
    for (const table of tables.filter((t) => t !== "members" && t !== "activity_log")) expect(await all(empty, table), table).toEqual(await all(live, table));
    for (const view of ["bank_balance", "savings_totals", "monthly_totals", "owed_to_me", "linked_totals"]) expect(await all(empty, view), view).toEqual(await all(live, view));
    for (const same of ["select id, email from auth.users order by id", "select user_id, kind, created_at from activity_log order by 1, 2", "select bucket_id, name, mime, encode(content, 'hex') hex from storage.objects order by name"]) {
      expect(await total(empty, same)).toEqual(await total(live, same));
    }
  }, 40_000);

  it("lets nobody back in without a new link", async () => {
    expect(await total(empty, "select display_name, role, status from members order by display_name")).toEqual([
      { display_name: "Ana", role: "member", status: "invited" }, { display_name: "Ben", role: "member", status: "removed" }, { display_name: "Owner", role: "owner", status: "invited" },
    ]);
  });
});

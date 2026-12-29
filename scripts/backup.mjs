// An encrypted copy of everything: people, records and receipts.
//   pnpm backup                   saves a copy in Documents/Money tracker backups
//   pnpm backup:restore <file>    puts a copy into a new, empty Supabase project
// Asks for the secret key and a passphrase, and keeps neither.
import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";

// Parents before the rows that point at them, which is the order a restore needs.
export const tables = ["members", "settings", "categories", "savings", "bills", "goals", "debts", "transactions", "budget_moves", "uploads", "drafts", "activity_log"];
const sortBy = { members: "user_id", settings: "user_id" };
const madeByDatabase = { transactions: ["bank_cents", "filed_under"], activity_log: ["id"] };
const mark = Buffer.from("MONEYBK1");
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const lock = (passphrase, salt) => scryptSync(passphrase.normalize("NFC"), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 });

export function seal(copy, passphrase) {
  const salt = randomBytes(16), iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", lock(passphrase, salt), iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(copy))), cipher.final()]);
  return Buffer.concat([mark, salt, iv, cipher.getAuthTag(), body]);
}

export function unseal(file, passphrase) {
  if (!file.subarray(0, 8).equals(mark)) throw new Error("That isn't a money tracker backup.");
  const open = createDecipheriv("aes-256-gcm", lock(passphrase, file.subarray(8, 24)), file.subarray(24, 36), { authTagLength: 16 });
  open.setAuthTag(file.subarray(36, 52));
  let body;
  try { body = Buffer.concat([open.update(file.subarray(52)), open.final()]); }
  catch { throw new Error("Wrong passphrase, or the file is damaged."); }
  return JSON.parse(gunzipSync(body));
}

async function readEverything(db) {
  const users = [];
  for (let page = 1, more = true; more; page++) {
    const found = ok(await db.auth.admin.listUsers({ page, perPage: 1000 })).users;
    users.push(...found.map(({ id, email }) => ({ id, email })));
    more = found.length === 1000;
  }
  const rows = {};
  for (const table of tables) {
    rows[table] = [];
    for (let from = 0, more = true; more; from += 1000) {
      const found = ok(await db.from(table).select("*").order(sortBy[table] ?? "id").range(from, from + 999));
      rows[table].push(...found);
      more = found.length === 1000;
    }
  }
  return { users, rows };
}

/** Reads until two passes match, so a change made halfway through can't leave a mixed copy. */
export async function takeCopy(db) {
  let copy = await readEverything(db);
  for (let tries = 0; ; tries++) {
    const again = await readEverything(db);
    if (JSON.stringify(again) === JSON.stringify(copy)) break;
    if (tries === 5) throw new Error("Records keep changing. Try again when nobody is using the app.");
    copy = again;
  }
  // shortcut: holds every receipt in memory, stream them to the file if they ever pass about 300 MB.
  const receipts = {};
  for (const path of new Set([...copy.rows.transactions.map((t) => t.receipt_path), ...copy.rows.uploads.map((u) => u.path), ...copy.rows.goals.map((g) => g.picture_path)])) {
    if (!path) continue;
    const file = ok(await db.storage.from("receipts").download(path));
    receipts[path] = { type: file.type, data: Buffer.from(await file.arrayBuffer()).toString("base64") };
  }
  return { made: new Date().toISOString(), ...copy, receipts };
}

/** Everyone comes back needing a new link: Supabase never gives out passwords or authenticators. */
export async function putBack(db, copy) {
  if (ok(await db.from("members").select("user_id").limit(1)).length) throw new Error("That project already has people in it. Restore only into a new, empty one.");
  const removed = new Set(copy.rows.members.filter((m) => m.status === "removed").map((m) => m.user_id));
  const made = [];
  try {
    for (const { id, email } of copy.users) {
      ok(await db.auth.admin.createUser({ id, email, email_confirm: true, password: randomBytes(36).toString("base64url"), ...(removed.has(id) && { ban_duration: "876000h" }) }));
      made.push(id);
    }
    const reset = new Date().toISOString();
    for (const table of tables) {
      let rows = (copy.rows[table] ?? []).map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => !madeByDatabase[table]?.includes(k))));
      if (table === "members") rows = rows.map((m) => ({ ...m, status: m.status === "removed" ? "removed" : "invited", access_reset_at: reset }));
      if (table === "transactions") rows.sort((a, b) => (a.shared_id ? 1 : 0) - (b.shared_id ? 1 : 0)); // the shared cost before what is owed for it
      for (let i = 0; i < rows.length; i += 500) ok(await db.from(table).insert(rows.slice(i, i + 500)));
    }
    for (const [path, { type, data }] of Object.entries(copy.receipts)) {
      ok(await db.storage.from("receipts").upload(path, Buffer.from(data, "base64"), { contentType: type, upsert: true }));
    }
  } catch (e) {
    for (const id of made) await db.auth.admin.deleteUser(id); // takes their rows with it, so it can be tried again
    throw e;
  }
  const owner = copy.rows.members.find((m) => m.role === "owner");
  const { email } = copy.users.find((u) => u.id === owner.user_id);
  ok(await db.rpc("set_owner_email", { address: email }));
  return ok(await db.auth.admin.generateLink({ type: "recovery", email })).properties.hashed_token;
}

export const summary = (copy) => `${copy.rows.members.length} people, ${copy.rows.transactions.length} transactions, ${Object.keys(copy.receipts).length} receipts`;

function ask(question, fallback) {
  if (process.env[fallback]) return process.env[fallback];
  if (process.platform !== "darwin") throw new Error(`Set ${fallback} first.`);
  const window = `on run a
    tell me to activate
    return text returned of (display dialog (item 1 of a) default answer "" with title "Money tracker backup" with hidden answer)
  end run`;
  try { return execFileSync("osascript", ["-e", window, question], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).replace(/\n$/, ""); }
  catch { throw new Error("Cancelled."); }
}

async function main([command, path]) {
  const { SUPABASE_URL, SITE_URL } = process.env;
  if (!SUPABASE_URL || !SITE_URL) throw new Error("Fill in .env.local first. See .env.example.");
  const restoring = command === "restore";
  if (restoring && !path) throw new Error("Say which file: pnpm backup:restore <file>");
  const file = restoring && readFileSync(path);
  const key = ask("Paste the SECRET key from Supabase (it starts with sb_secret_):", "SUPABASE_SECRET_KEY").trim();
  const passphrase = ask(restoring ? "The passphrase for this backup:" : "Choose a passphrase of at least 14 characters. Keep it in your password manager: without it, nobody can open the backup.", "BACKUP_PASSPHRASE");
  const db = createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });

  if (restoring) {
    const copy = unseal(file, passphrase);
    const token = await putBack(db, copy);
    console.log(`Restored ${summary(copy)}, from ${copy.made}.\n\nOpen this once to get back in. Don't share it:\n\n${SITE_URL.replace(/\/$/, "")}/welcome#recovery.${token}\n\nThen reset access for everyone else from Admin, and send each of them their new link.`);
    return;
  }
  if (passphrase.length < 14) throw new Error("Use at least 14 characters.");
  if (ask("Type the passphrase once more:", "BACKUP_PASSPHRASE") !== passphrase) throw new Error("The two passphrases don't match. Nothing was saved.");
  const copy = await takeCopy(db);
  const folder = path ?? join(homedir(), "Documents", "Money tracker backups");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const target = join(folder, `${copy.made.slice(0, 19).replace(/:/g, "-")}.backup`);
  writeFileSync(target, seal(copy, passphrase), { flag: "wx", mode: 0o600 });
  // Read it back from the disk: a backup that won't open is worse than none.
  if (JSON.stringify(unseal(readFileSync(target), passphrase)) !== JSON.stringify(copy)) throw new Error(`The saved file doesn't match. Don't rely on ${target}`);
  console.log(`Saved ${summary(copy)}.\nOpened it again to check: everything matches.\n${target}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}

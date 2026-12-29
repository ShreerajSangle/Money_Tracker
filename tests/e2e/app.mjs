// Starts the built app against the stand-in Supabase and opens real browser windows on it.
// Needs Google Chrome. Uses separate, empty profiles, never your own.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { promisify } from "node:util";
import { chromium } from "playwright-core";
import { startFakeSupabase, totp } from "./fake-supabase.mjs";

// Each walkthrough has its own port, so they can run side by side.
const app = Number(process.env.E2E_PORT ?? 3177), api = app + 20000, groq = app + 30000, shots = process.env.SHOTS;
export const groqPort = groq;
export const site = `http://localhost:${app}`;
const env = { ...process.env, SUPABASE_URL: `http://127.0.0.1:${api}`, SUPABASE_PUBLISHABLE_KEY: "test-publishable", SUPABASE_SECRET_KEY: "test-secret", SITE_URL: site, LEAKED_PASSWORDS_URL: `http://127.0.0.1:${api}`,
  // Always the pretend one, so a real key in .env.local is never used here.
  GROQ_API_KEY: "test-groq-key", DEFAULT_MODELS: "", GROQ_BASE_URL: `http://127.0.0.1:${groq}/v1` };
let browser;
const problems = [];

export const visitor = async (options = {}) => {
  return tab(await browser.newContext({ viewport: { width: 1360, height: 900 }, reducedMotion: "reduce", ...options }));
};
/** Another page for someone already signed in, so slow checks can run side by side. */
export const tab = async (context) => {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("console", (m) => { if (m.type() === "error" && !/status of 4\d\d/.test(m.text())) problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(String(e)));
  // Says yes to every question the app asks, as someone sure of themselves would. Set window.__ask to answer one yourself.
  await page.addInitScript(() => new MutationObserver(() => { if (!window.__ask) document.querySelector("dialog.confirm[open] [data-yes]")?.click(); }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] }));
  return page;
};
export const phoneSize = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
export const at = (page, path) => page.waitForURL((u) => u.pathname === path);
export const step = (name) => console.log("ok  ", name);
/** Opens everything folded away on a page. */
export const unfold = async (page) => { await page.locator("main h1").waitFor(); await page.evaluate(() => { for (const d of document.querySelectorAll("main details")) d.open = true; for (const box of document.querySelectorAll("main .show-all")) box.checked = true; }); };
export const press = (page, name) => page.getByRole("button", { name, exact: true }).click();
/** The same browser opened again later: its cookies are kept, and the hour-long token inside them has run out. */
export async function reopen(page) {
  const { cookies } = await page.context().storageState();
  await page.context().close();
  const parts = cookies.filter((c) => c.name.startsWith("sb-")).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const session = JSON.parse(Buffer.from(parts.map((c) => c.value).join("").replace(/^base64-/, ""), "base64url"));
  const value = `base64-${Buffer.from(JSON.stringify({ ...session, expires_at: 1 })).toString("base64url")}`, name = parts[0].name.replace(/\.\d+$/, "");
  const chunks = value.length > 3180 ? value.match(/.{1,3180}/g).map((v, i) => [`${name}.${i}`, v]) : [[name, value]];
  const again = await visitor();
  await again.context().addCookies([...cookies.filter((c) => !parts.includes(c)), ...chunks.map(([name, value]) => ({ ...parts[0], name, value }))]);
  return again;
}
/** Fills the three setup steps. `pay` answers the last one. */
export async function setUp(page, { currency = "Euro, €", main, others = [], budgets = {}, pay }) {
  await page.getByLabel("Your currency").selectOption({ label: currency });
  await page.getByLabel("In your main account").fill(main);
  for (const [i, [name, holds]] of others.entries()) {
    await press(page, "Add another account");
    const row = page.getByRole("group", { name: `Account ${i + 2}` });
    await row.getByLabel("Account", { exact: true }).fill(name); await row.getByLabel("In it now").fill(holds);
  }
  await shot(page, "setup-1", { fullPage: true }); await press(page, "Continue"); await page.getByText("Step 2 of 3.").waitFor();
  for (const [name, limit] of Object.entries(budgets)) await page.getByLabel(name).fill(limit);
  await shot(page, "setup-2", { fullPage: true }); await press(page, "Continue"); await page.getByText("Step 3 of 3.").waitFor();
  await pay(); await shot(page, "setup-3", { fullPage: true });
}
export const shot = async (page, name, options = {}) => { if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/${name}.png`, ...options }).catch((e) => console.warn("no picture:", name, e.message.split("\n")[0])); } };

export async function join(page, link, password) {
  await page.goto(link); await shot(page, "welcome");
  await press(page, "Get started"); await at(page, "/set-up");
  const leaked = "password123456789";
  await page.getByLabel("New password").fill(leaked); await page.getByLabel("Same password again").fill(leaked);
  await press(page, "Continue"); await page.getByText("known leak").waitFor();
  await page.getByLabel("New password").fill(password);
  await page.getByLabel("Same password again").fill(password);
  await press(page, "Continue"); await at(page, "/set-up/authenticator");
  await press(page, "Show the QR code");
  await page.getByText("Can’t scan it?").click();
  const secret = await page.locator("code").innerText();
  await shot(page, "authenticator");
  await page.getByLabel("6-digit code").fill("000000"); await press(page, "Turn it on");
  await page.getByText("That code didn’t work").waitFor();
  await page.getByLabel("6-digit code").fill(totp(secret)); await press(page, "Turn it on");
  await at(page, "/account");
  return secret;
}
export const ownerLink = async () => (await promisify(execFile)("node", ["scripts/owner-link.mjs", "owner@example.com", "Owner"], { env })).stdout.match(/http\S+/)[0];

/** Runs the checks, then always stops everything it started. `people` can already sign in, see startFakeSupabase. */
export async function run(seconds, checks, people) {
  const fake = await startFakeSupabase(api, "test-secret", people, site);
  env.OWNER_EMAIL = people?.people.find((p) => p.role === "owner").email ?? "owner@example.com";
  const next = spawn("node_modules/.bin/next", ["start", "-p", String(app)], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; next.stdout.on("data", (d) => (log += d)); next.stderr.on("data", (d) => (log += d));
  browser = await chromium.launch({ channel: "chrome" });
  let failed = false;
  setTimeout(() => { console.error(`FAILED: took over ${seconds} seconds\n`, log.slice(-2000)); next.kill(); process.exit(1); }, seconds * 1000).unref();
  try {
    for (let i = 0; ; i++) { try { await fetch(`${site}/sign-in`); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }
    await checks(fake.db, fake);
    assert.deepEqual(problems, [], "no browser errors or blocked scripts");
    step("no browser errors or blocked scripts");
  } catch (e) {
    failed = true;
    for (const [i, page] of browser.contexts().flatMap((c) => c.pages()).entries()) await shot(page, `failed-${i}`, { fullPage: true });
    console.error("FAILED", e, "\nserver log:\n", log.slice(-3000), "\nbrowser problems:\n", problems.slice(0, 8));
  } finally {
    await browser.close(); next.kill(); await fake.close();
  }
  process.exit(failed ? 1 : 0);
}

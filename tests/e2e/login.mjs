// Walks through joining, login, locking, removal and reset in a real browser.
import assert from "node:assert/strict";
import { at, join, ownerLink, phoneSize, press, run, shot, site, step, visitor } from "./app.mjs";
import { totp } from "./fake-supabase.mjs";

await run(75, async () => {
  const stranger = await visitor();
  for (const path of ["/", "/spending", "/budgets", "/bills", "/goals", "/debts", "/reports", "/account", "/admin", "/set-up", "/verify"]) {
    await stranger.goto(site + path); assert.equal(new URL(stranger.url()).pathname, "/sign-in", path);
  }
  const headers = (await stranger.goto(`${site}/sign-in`)).headers();
  assert.match(headers["content-security-policy"], /script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  assert.match(headers["cache-control"], /no-store/);
  await shot(stranger, "sign-in");
  step("signed-out visitors reach only the login page");

  const firstLink = await ownerLink();
  const owner = await visitor();
  const ownerSecret = await join(owner, firstLink, "correct horse battery staple");
  await shot(owner, "account");
  const cookies = await owner.context().cookies();
  assert.ok(cookies.some((c) => c.name.startsWith("sb-")) && cookies.every((c) => c.httpOnly), "all cookies hidden from scripts");
  step("owner joins from a one-time link with password and authenticator");

  await stranger.goto(firstLink); await press(stranger, "Get started");
  await stranger.getByText("already used").waitFor();
  step("a used link is refused");

  const makeInvite = async (name) => {
    await owner.goto(`${site}/admin`);
    await owner.getByLabel("Name").fill(name); await owner.getByLabel("Email").fill(`${name.toLowerCase()}@example.com`);
    await press(owner, "Create invite link");
    return owner.locator("code").innerText();
  };
  const ana = await visitor();
  const anaSecret = await join(ana, await makeInvite("Ana"), "purple monkey dishwasher sky");
  await owner.goto(`${site}/admin`); await shot(owner, "admin");
  await ana.goto(`${site}/admin`); await at(ana, "/start"); // sent home, and home asks a new member to set up
  step("a member joins, and cannot open Admin");

  const thief = await visitor();
  await thief.goto(`${site}/sign-in`);
  await thief.getByLabel("Email").fill("ana@example.com"); await thief.getByLabel("Password").fill("wrong password here");
  await press(thief, "Continue"); await thief.getByText("don’t match").waitFor();
  await thief.getByLabel("Email").fill("ana@example.com"); await thief.getByLabel("Password").fill("purple monkey dishwasher sky");
  await press(thief, "Continue"); await at(thief, "/verify"); await shot(thief, "verify");
  for (const path of ["/", "/spending", "/account"]) { await thief.goto(site + path); assert.equal(new URL(thief.url()).pathname, "/verify", path); }
  step("a stolen password gets no further than the code screen");

  await ana.context().clearCookies({ name: "mt_active" });
  await ana.goto(`${site}/spending`); await at(ana, "/verify");
  await ana.getByLabel("6-digit code").fill(totp(anaSecret)); await press(ana, "Unlock"); await at(ana, "/spending");
  step("an idle session locks, then reopens where it left off");

  await owner.goto(`${site}/admin`);
  await press(owner, "Remove"); await owner.getByText("Removed", { exact: true }).waitFor();
  await ana.goto(`${site}/spending`); await at(ana, "/no-access");
  step("a removed person is cut off on their next page");

  await press(owner, "Let back in");
  const back = await owner.locator("code").innerText();
  for (const page of [ana, thief]) { await page.goto(`${site}/set-up`); assert.equal(new URL(page.url()).pathname, "/no-access"); }
  const anaAgain = await visitor();
  await join(anaAgain, back, "entirely new password words");
  step("after a reset, only the new link gets back in, never an old session or password");

  const phone = await visitor(phoneSize);
  await phone.goto(`${site}/sign-in`);
  await phone.getByLabel("Email").fill("owner@example.com"); await phone.getByLabel("Password").fill("correct horse battery staple");
  await press(phone, "Continue"); await at(phone, "/verify");
  await phone.getByLabel("6-digit code").fill(totp(ownerSecret)); await press(phone, "Unlock"); await at(phone, "/start"); // nothing is set up yet
  await shot(phone, "phone-start");
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling on a phone");
  await phone.goto(`${site}/account`); await shot(phone, "phone-account");
  step("the owner signs in on a phone");

  await owner.goto(`${site}/account`);
  await press(owner, "Switch light or dark"); await owner.locator('html[data-theme="dark"]').waitFor(); await shot(owner, "account-dark");
  await owner.goto(`${site}/account`);
  await press(owner, "Sign out everywhere"); await at(owner, "/sign-in");
  const sent = await phone.evaluate(() => fetch("/spending").then((r) => r.text()));
  assert.ok(!/spent this week|In the bank|All payments/.test(sent), "no money is sent to an ended session");
  await phone.goto(`${site}/spending`);
  await phone.waitForURL((u) => u.pathname !== "/spending");
  step("signing out everywhere ends the phone’s session too");
});

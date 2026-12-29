// Walks through joining, login, locking, removal and reset in a real browser.
import assert from "node:assert/strict";
import { at, join, ownerLink, phoneSize, press, reopen, run, shot, site, step, visitor } from "./app.mjs";
import { totp } from "./fake-supabase.mjs";

await run(150, async (db, fake) => {
  const stranger = await visitor();
  for (const path of ["/spending", "/budgets", "/bills", "/goals", "/debts", "/accounts", "/reports", "/account", "/account/delete", "/admin", "/set-up", "/verify", "/nothing-here"]) {
    await stranger.goto(site + path); assert.equal(new URL(stranger.url()).pathname, "/sign-in", path);
  }
  const headers = (await stranger.goto(`${site}/sign-in`)).headers();
  assert.match(headers["content-security-policy"], /script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  assert.match(headers["cache-control"], /no-store/);
  assert.deepEqual(["cross-origin-resource-policy", "x-frame-options", "x-content-type-options"].map((h) => headers[h]), ["same-origin", "DENY", "nosniff"]);
  await shot(stranger, "sign-in");
  step("signed-out visitors reach none of the private pages");

  // What anyone may read: each page has its own title, a description, one main heading and a way back home.
  const titles = new Set();
  for (const path of ["/", "/privacy", "/terms", "/cookies", "/delete-data", "/contact", "/sign-in"]) {
    const answer = await stranger.goto(site + path);
    assert.equal(answer.status(), 200, path); assert.equal(new URL(stranger.url()).pathname, path, path);
    titles.add(await stranger.title());
    assert.ok((await stranger.locator('meta[name="description"]').getAttribute("content")).length > 40, `${path} describes itself`);
    assert.equal(await stranger.locator("h1").count(), 1, `${path} has one main heading`);
    assert.ok(await stranger.locator('header a[href="/"], main a[href="/"]').count(), `${path} has a logo that leads home`);
    for (const href of await stranger.locator("a[href^='/']").evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute("href")))])) assert.ok((await stranger.request.get(site + href)).ok(), `${href}, linked from ${path}`);
    for (const width of [320, 1440]) { await stranger.setViewportSize({ width, height: 900 }); assert.ok(await stranger.evaluate(() => [...document.querySelectorAll("body *")].every((e) => e.closest("[aria-hidden=true]") || e.getBoundingClientRect().right <= innerWidth + 1)), `${path} fits ${width}px`); }
  }
  assert.equal(titles.size, 7, "no two pages share a title");
  for (const file of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/icon-512.png", "/manifest.webmanifest"]) assert.equal((await stranger.request.get(site + file, { maxRedirects: 0 })).status(), 200, file);
  await stranger.setViewportSize({ width: 1280, height: 800 }); await stranger.goto(site);
  assert.ok(await stranger.getByRole("main").getByRole("link", { name: "Sign in" }).first().isVisible());
  await shot(stranger, "landing");
  await stranger.getByLabel("What did you buy?").fill("coffee 4.50"); await press(stranger, "Add it");
  await stranger.getByText("Coffee, €4.50").waitFor(); await stranger.getByRole("img", { name: "€179.50" }).waitFor();
  await stranger.getByLabel("What did you buy?").fill("coffee"); await press(stranger, "Add it");
  await stranger.getByText("Add a price too").waitFor();
  step("the public pages open, describe themselves, link only to pages that exist, and the try-out works");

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
    await press(owner, "Send invite"); await owner.getByText(`Sent to ${name.toLowerCase()}@example.com.`).waitFor();
    await shot(owner, "admin-sent"); assert.equal(await owner.locator("code").count(), 0, "the link goes to them, not to the owner");
    return mailed(`${name.toLowerCase()}@example.com`);
  };
  /** The link in the one email that person just got. */
  const mailed = (to) => {
    assert.equal(fake.mail.length, 1, "one email"); const [m] = fake.mail.splice(0); assert.equal(m.to, to);
    const link = m.html.match(/href="([^"]+)"/)[1]; assert.equal(new URL(link).searchParams.get("redirect_to"), `${site}/welcome`); return link;
  };
  let ana = await visitor();
  const anaSecret = await join(ana, await makeInvite("Ana"), "purple monkey dishwasher sky");
  // An address that doesn't exist, and a server that's down: the invite isn't lost.
  await owner.goto(`${site}/admin`); await owner.getByLabel("Name").fill("Nobody"); await owner.getByLabel("Email").fill("bounce@example.com"); await press(owner, "Send invite");
  await owner.getByText("The email couldn’t be sent. Send this link privately.").waitFor(); assert.match(await owner.locator("code").innerText(), /\/welcome#invite\.\w+$/); await shot(owner, "admin-not-sent", { fullPage: true });
  await db.query("delete from auth.users where email = 'bounce@example.com'");
  // Inviting someone again before they joined sends a newer link, and keeps them.
  const first = await makeInvite("Cleo"), second = await makeInvite("Cleo"), cleo = await visitor(); assert.notEqual(first, second);
  assert.equal((await db.query("select count(*)::int n from members where display_name = 'Cleo'")).rows[0].n, 1);
  await cleo.goto(first); await press(cleo, "Get started"); await cleo.getByText("already used").waitFor();
  await cleo.goto(second); await cleo.reload(); await press(cleo, "Get started"); await at(cleo, "/set-up");
  await cleo.goBack(); await at(cleo, "/welcome"); assert.equal(new URL(cleo.url()).hash, "", "the session isn't left in the history"); await cleo.context().close();
  await db.query("delete from auth.users where email = 'cleo@example.com'");
  // An emailed link lets in people who are joining, never someone who already has a password.
  await fetch(`${fake.url}/auth/v1/recover?redirect_to=${encodeURIComponent(`${site}/welcome`)}`, { method: "POST", body: JSON.stringify({ email: "ana@example.com" }) });
  const sly = await visitor(); await sly.goto(mailed("ana@example.com")); await press(sly, "Get started"); await sly.getByText("already used").waitFor();
  assert.ok(!(await sly.context().cookies()).some((c) => c.name.startsWith("sb-") && c.value), "and leaves no session behind"); await sly.context().close();
  step("an invite is emailed to the person, a second one replaces it, and the link shows only when the email fails");
  await owner.goto(`${site}/admin`); await shot(owner, "admin");
  const noAdmin = async (page, who) => {
    await page.goto(`${site}/admin`); await page.getByRole("heading", { name: "There’s nothing here." }).waitFor();
    assert.ok(!/Who has access|Invite someone|Recent activity/.test(await page.content()), `${who} is told nothing about Admin`);
    await page.goto(`${site}/account`); assert.equal(await page.locator('a[href="/admin"]').count(), 0, `${who} sees no link to Admin`);
  };
  await noAdmin(ana, "a member");
  // Even the owner's role isn't enough without the one address.
  await db.query("update members set role = 'member' where role = 'owner'"); await db.query("update members set role = 'owner' where display_name = 'Ana'");
  await noAdmin(ana, "someone given the role");
  await db.query("update members set role = 'member' where display_name = 'Ana'"); await db.query("update members set role = 'owner' where display_name = 'Owner'");
  await owner.goto(`${site}/admin`); await owner.getByRole("heading", { name: "Who has access." }).waitFor(); await owner.getByText("Nobody was stopped").waitFor();
  step("a member joins, and to anyone but the owner’s address there is no Admin");

  const thief = await visitor();
  await thief.goto(`${site}/sign-in`);
  await thief.getByLabel("Email").fill("ana@example.com"); await thief.getByLabel("Password").fill("wrong password here");
  await press(thief, "Continue"); await thief.getByText("don’t match").waitFor();
  await thief.getByLabel("Email").fill("ana@example.com"); await thief.getByLabel("Password").fill("purple monkey dishwasher sky");
  await press(thief, "Continue"); await at(thief, "/verify"); await shot(thief, "verify");
  for (const path of ["/", "/spending", "/account"]) { await thief.goto(site + path); assert.equal(new URL(thief.url()).pathname, "/verify", path); }
  step("a stolen password gets no further than the code screen");

  // Guessing, from somewhere else than Ana's own connection.
  const guesser = await visitor({ extraHTTPHeaders: { "x-real-ip": "198.51.100.9" } }), guess = async (page, password) => {
    await page.goto(`${site}/sign-in`); await page.getByLabel("Email").fill("ana@example.com"); await page.getByLabel("Password").fill(password); await press(page, "Continue");
  };
  for (let i = 0; i < 5; i++) { await guess(guesser, `wrong guess number ${i}`); await guesser.getByText("don’t match").waitFor(); }
  await guess(guesser, "purple monkey dishwasher sky"); await guesser.getByText("Too many attempts. Try again in 15 minutes.").waitFor(); await shot(guesser, "stopped");
  assert.equal(new URL(guesser.url()).pathname, "/sign-in", "even the right password is refused by then");
  assert.equal((await db.query("select count(*)::int n from private.tries where key !~ '^[0-9a-f]{64}$'")).rows[0].n, 0, "nothing says who it was");
  await guess(thief, "purple monkey dishwasher sky"); await at(thief, "/verify"); // someone else's connection still works
  const sixDigits = async (code) => { await thief.goto(`${site}/verify`); await thief.getByLabel("6-digit code").fill(code); await press(thief, "Unlock"); };
  await db.query("delete from private.tries where kind = 'code'"); // she mistyped one while joining, and that counts too
  for (let i = 0; i < 5; i++) { await sixDigits("000000"); await thief.getByText("That code didn’t work").waitFor(); }
  await sixDigits(totp(anaSecret)); await thief.getByText("Too many attempts. Try again in 15 minutes.").waitFor();
  await owner.goto(`${site}/admin`); for (const what of ["Password guesses", "6-digit code guesses"]) await owner.getByText(what).waitFor(); await shot(owner, "admin-stopped");
  await db.query("update private.tries set started_at = started_at - interval '16 minutes'");
  step("guessing stops after five tries, without locking anyone else out, and the owner can see it");

  const signIn = async (page) => {
    await page.goto(`${site}/sign-in`); await page.getByLabel("Email").fill("ana@example.com"); await page.getByLabel("Password").fill("purple monkey dishwasher sky");
    await press(page, "Continue"); await at(page, "/verify");
    await page.getByLabel("6-digit code").fill(totp(anaSecret)); await press(page, "Unlock"); await page.waitForURL((u) => u.pathname !== "/verify");
  };
  const stays = async (page, why) => { for (const path of ["/account", "/start"]) { await page.goto(site + path, { waitUntil: "networkidle" }); assert.equal(new URL(page.url()).pathname, path, why); } };
  await db.query("update members set access_reset_at = now() - interval '1 year' where display_name = 'Ana'"); // an account older than its codes
  await stays(ana, "another page"); await ana.reload(); assert.equal(new URL(ana.url()).pathname, "/start", "a refresh");
  fake.age(1); ana = await reopen(ana); await stays(ana, "the browser reopened the next day");
  await ana.goto(`${site}/sign-in`); assert.notEqual(new URL(ana.url()).pathname, "/sign-in", "nobody signed in is asked to sign in");
  step("a code is asked for once, not on a refresh, a new page or a reopened browser");

  await ana.goto(`${site}/account`); await press(ana, "Sign out"); await at(ana, "/sign-in");
  await ana.goBack(); await ana.waitForTimeout(300);
  assert.ok(!/Hello, Ana/.test(await ana.locator("body").innerText()), "Back shows nothing private after signing out");
  await ana.goto(`${site}/account`); await at(ana, "/sign-in");
  await signIn(ana); await stays(ana, "signed in again");
  step("signing out takes the password and a new code to undo");

  fake.age(31); ana = await reopen(ana);
  await ana.goto(`${site}/account`); await at(ana, "/sign-in");
  assert.ok(!(await ana.context().cookies()).some((c) => c.name.startsWith("sb-") && c.value), "the old session is gone from the browser");
  await signIn(ana); await stays(ana, "signed in after the limit");
  step("after 30 days it takes the password and a new code");
  await owner.goto(`${site}/account`); // hers is an hour-long token issued before, so the page still opens

  await owner.goto(`${site}/admin`);
  await press(owner, "Remove"); await owner.getByText("Removed", { exact: true }).waitFor();
  await ana.goto(`${site}/spending`); await at(ana, "/no-access");
  step("a removed person is cut off on their next page");

  await press(owner, "Let back in");
  await owner.getByText("Sent to ana@example.com.").waitFor(); const back = mailed("ana@example.com");
  for (const page of [ana, thief]) { await page.goto(`${site}/set-up`); assert.equal(new URL(page.url()).pathname, "/no-access"); }
  const anaAgain = await visitor();
  await join(anaAgain, back, "entirely new password words");
  step("after a reset, only the new link gets back in, never an old session or password");

  // Deleting: the wrong words change nothing, then everything of hers goes and the owner's stays.
  const { rows: [her] } = await db.query("select user_id from members where display_name = 'Ana'"), { rows: [me] } = await db.query("select user_id from members where role = 'owner'");
  for (const { user_id } of [her, me]) await db.query("insert into storage.objects (bucket_id, name) values ('receipts', $1 || '/a.jpg'), ('receipts', $1 || '/b.pdf')", [user_id]);
  const files = async (who) => (await db.query("select count(*)::int n from storage.objects where name like $1 || '/%'", [who])).rows[0].n;
  await owner.goto(`${site}/account/delete`); await owner.getByText("Other people still use this site").waitFor();
  assert.equal(await owner.getByRole("button", { name: "Delete everything" }).count(), 0, "the owner can’t leave others without anyone to let them in");
  await anaAgain.goto(`${site}/account`); await anaAgain.getByRole("link", { name: "Delete your account" }).click(); await at(anaAgain, "/account/delete"); await shot(anaAgain, "delete");
  await anaAgain.getByLabel("Type delete to confirm").fill("no"); await press(anaAgain, "Delete everything");
  await anaAgain.getByText("Type the word delete").waitFor(); assert.equal(await files(her.user_id), 2);
  await anaAgain.getByLabel("Type delete to confirm").fill("delete"); await press(anaAgain, "Delete everything");
  await at(anaAgain, "/delete-data"); await anaAgain.getByRole("heading", { name: "Your account is gone." }).waitFor();
  assert.equal((await db.query("select count(*)::int n from members where user_id = $1", [her.user_id])).rows[0].n, 0);
  assert.deepEqual([await files(her.user_id), await files(me.user_id)], [0, 2], "her files are gone, the owner’s are not");
  await anaAgain.goto(`${site}/spending`); await at(anaAgain, "/sign-in");
  step("someone can delete their own account, and only theirs");

  const downloads = [];
  for (let i = 0; i < 11; i++) downloads.push((await owner.request.get(`${site}/account/examples`)).status());
  assert.deepEqual(downloads, [...Array(10).fill(200), 429]);
  step("downloads stop after ten in an hour");

  const lost = await owner.goto(`${site}/nothing-here`); assert.equal(lost.status(), 404);
  await owner.getByRole("heading", { name: "There’s nothing here." }).waitFor(); assert.match(await owner.title(), /Page not found/);
  await owner.getByRole("link", { name: "Go to Overview" }).click(); await owner.waitForURL((u) => u.pathname !== "/nothing-here"); await shot(owner, "after-404");
  step("a wrong address says so and leads back");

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

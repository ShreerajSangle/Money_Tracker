// Money someone already had, earned and moved, kept apart across accounts, and a currency for each person.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { at, phoneSize, press, run, setUp, shot, site, step, unfold, visitor } from "./app.mjs";

const password = "correct horse battery staple", code = "123456";
const people = [{ name: "Sam", role: "owner", email: "sam@example.com", password }, { name: "Ana", role: "member", email: "ana@example.com", password }];
const plusDays = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(Date.now() + n * 86_400_000);
const today = plusDays(0), pages = ["", "spending", "budgets", "bills", "goals", "debts", "accounts", "reports", "account"];
const pounds = (cents) => `£${new Intl.NumberFormat("en-GB", { minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100)}`;
const see = (page, text) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor();
const go = async (page, p) => { await page.goto(`${site}/${p}`); await page.locator("main h1").waitFor(); assert.notEqual(await page.locator("h1").innerText(), "That didn’t load.", `/${p} loads`); };
const settles = async (read, wanted, what) => { let got; for (let i = 0; i < 80; i++) { got = await read(); if (got === wanted) return; await new Promise((r) => setTimeout(r, 50)); } assert.equal(got, wanted, what); };
const signIn = async (email) => {
  const page = await visitor();
  await page.goto(`${site}/sign-in`); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill(password);
  await press(page, "Continue"); await at(page, "/verify");
  await page.getByLabel("6-digit code").fill(code); await press(page, "Unlock"); await page.waitForURL((u) => u.pathname !== "/verify");
  return page;
};

await run(100, async (db) => {
  const one = async (sql, ...values) => Object.values((await db.query(sql, values)).rows[0])[0];
  const sam = await one("select user_id from members where display_name = 'Sam'");
  const me = await signIn("sam@example.com"), sheet = me.getByRole("dialog");
  await go(me, "start");
  await setUp(me, { currency: "British pound, £", main: "1000", others: [["Backup account", "£400"]], budgets: { "Eating out & takeaways": "300" }, pay: async () => {
    await me.getByLabel("How often you’re paid").selectOption("weekly"); await me.getByLabel("Payday", { exact: true }).selectOption(String((new Date(`${today}T00:00:00Z`).getUTCDay() + 3) % 7 || 7));
    await me.getByLabel("Cushion").fill("0");
  } });
  await press(me, "Start tracking"); await at(me, "/");
  await go(me, "accounts");
  /** What Accounts says, by name. */
  const says = async (name) => { const row = me.locator("dl > div").filter({ has: me.locator("dt", { hasText: new RegExp(`^${name}$`) }) }).filter({ visible: true }).first(); return row.locator("dd").innerText(); };
  const shows = async (wanted, what) => { for (const [name, amount] of Object.entries(wanted)) await settles(() => says(name), amount, `${what}: ${name}`); };
  await shows({ "Main account": "£1,000", "Backup account": "£400", "Received this week": "£0", "Received this month": "£0" }, "opening"); await see(me, "£1,400 in all");
  assert.equal(await one("select count(*)::int from transactions where kind = 'income'"), 0);
  await shot(me, "accounts-opening", { fullPage: true });
  await go(me, "budgets"); await see(me, "£300 left this month."); await go(me, "accounts");
  step("setup saves what each account already holds, and none of it counts as received");

  await press(me, "Add salary, received this month £0"); await sheet.getByLabel("What you received").waitFor(); await me.keyboard.press("Escape"); await sheet.waitFor({ state: "detached" });
  const receive = async (amount, into) => {
    await press(me, "Salary received"); await sheet.getByLabel("What you received").fill(amount);
    if (into) await sheet.getByLabel("Which account did it go into?").selectOption({ label: into });
    await sheet.getByRole("button", { name: "Save it" }).click(); await sheet.waitFor({ state: "detached" });
  };
  const move = async (amount, from, to) => {
    await press(me, "Move money"); await sheet.getByLabel("How much").fill(amount);
    await sheet.getByLabel("From", { exact: true }).selectOption({ label: from }); await sheet.getByLabel("To", { exact: true }).selectOption({ label: to });
    await sheet.getByRole("button", { name: "Move it" }).click();
  };
  const moved = () => sheet.waitFor({ state: "detached" });
  await receive("£500"); await move("300", "Main account", "Backup account"); await moved();
  const example = { "Main account": "£1,200", "Backup account": "£700", "Received this week": "£500", "Received this month": "£500" };
  await shows(example, "the £500 and £300 example"); await see(me, "Main account to Backup account");
  await go(me, "reports");
  for (const [box, amount] of [["Earned", "£500"], ["Spent", "£0"]]) await me.getByRole("region", { name: box, exact: true }).getByRole("img", { name: amount, exact: true }).waitFor();
  await shot(me, "accounts-report", { fullPage: true });
  await me.getByText("Moved between accounts").click(); await press(me, "Undo £300, Main account to Backup account"); await see(me, "£500 this week"); await me.getByText("Moved between accounts").waitFor({ state: "detached" });
  await go(me, "accounts"); await shows({ "Main account": "£1,500", "Backup account": "£400", "Received this month": "£500" }, "transfer undone");
  await go(me, "reports"); await me.getByRole("button", { name: /^Delete Salary/ }).click(); await see(me, "Nothing yet. Add your salary when it arrives.");
  await go(me, "accounts"); await shows({ "Main account": "£1,000", "Backup account": "£400", "Received this month": "£0" }, "salary undone");
  step("£500 received and £300 moved: right in both accounts, nothing spent, and each step undone");

  await receive("250", "Backup account"); await shows({ "Main account": "£1,000", "Backup account": "£650", "Received this week": "£250" }, "salary into savings");
  await me.getByRole("button", { name: "Add a savings account" }).first().click(); await sheet.getByLabel("Name").fill("Holiday pot"); await sheet.getByLabel("In it now").fill("50"); await press(me, "Add account"); await moved(); await see(me, "£1,700 in all");
  await move("900", "Backup account", "Holiday pot"); await see(me, "There is £650 in Backup account.");
  await sheet.getByLabel("How much").fill("150"); await press(me, "Move it"); await moved();
  await shows({ "Main account": "£1,000", "Backup account": "£500", "Holiday pot": "£200", "Received this month": "£250" }, "between savings"); await see(me, "£1,700 in all");
  await press(me, "Move money"); await sheet.getByLabel("From", { exact: true }).selectOption({ label: "Backup account" });
  assert.equal(await sheet.getByLabel("To", { exact: true }).locator("option:checked").innerText(), "Main account", "picking the same account twice swaps them");
  // Sent by hand, past the form.
  const force = (name, value) => me.evaluate(([n, v]) => { const el = document.querySelector(`dialog [name="${n}"], [role="dialog"] [name="${n}"]`); el.value = v; }, [name, value]);
  await sheet.getByLabel("How much").fill("5"); await force("from", ""); await force("to", ""); await press(me, "Move it"); await see(me, "Choose two different accounts.");
  await me.keyboard.press("Escape");
  step("salary straight into savings, savings to savings, and no overdrawing or moving to the same account");

  await go(me, "accounts"); await press(me, "Edit Backup account"); await sheet.getByLabel("In it now").fill("512.34"); await press(me, "Save"); await moved();
  const backup = me.getByRole("region", { name: "In Backup account" }); await backup.getByRole("img", { name: "£512.34", exact: true }).waitFor();
  const line = (name) => backup.locator("dl > div").filter({ hasText: name }).locator("dd").innerText();
  assert.deepEqual([await line("Opening balance"), await line("Salary paid in"), await line("Corrections")], ["£400", "£250", "£12.34"]);
  await shot(me, "accounts-bills", { fullPage: true });
  await press(me, "Edit Backup account"); await sheet.getByRole("button", { name: /^Delete/ }).click(); await see(me, "This account has salary in it"); await me.keyboard.press("Escape");
  await go(me, "accounts"); await shows({ "Backup account": "£512.34", "Received this month": "£250" }, "corrected");
  await go(me, "reports"); await me.getByRole("button", { name: /^Edit Salary/ }).click(); await sheet.getByLabel("Which account did it go into?").selectOption({ label: "Main account" }); await press(me, "Save"); await moved();
  await go(me, "accounts"); await shows({ "Main account": "£1,250", "Backup account": "£262.34" }, "salary moved to the right account");
  const editMain = async (amount) => { await press(me, "Edit Main account"); await sheet.getByLabel("In it now").fill(amount); await press(me, "Save"); };
  await press(me, "Edit Main account"); assert.equal(await sheet.getByLabel("In it now").inputValue(), "1250", "it starts from what is there"); await shot(me, "accounts-edit-main"); await me.keyboard.press("Escape"); await moved();
  await editMain("lots"); await see(me, "Enter the balance as a number, like 620.50."); await me.keyboard.press("Escape"); await moved();
  await editMain("1300.50"); await moved(); await see(me, "Corrected by £50.50."); await shows({ "Main account": "£1,300.50", "Backup account": "£262.34", "Received this month": "£250" }, "main account edited");
  await go(me, "reports"); for (const [box, amount] of [["Earned", "£250"], ["Spent", "£0"]]) await me.getByRole("region", { name: box, exact: true }).getByRole("img", { name: amount, exact: true }).waitFor();
  await go(me, "accounts"); await editMain("1250"); await moved(); await shows({ "Main account": "£1,250" }, "main account edited back");
  // The same from the amounts in "Your accounts".
  const yours = me.locator("section").filter({ has: me.getByRole("heading", { name: "Your accounts" }) }), tap = (role, name) => yours.getByRole(role, { name, exact: true }).click();
  await tap("button", "Edit Main account, £1,250"); await sheet.getByLabel("In it now").fill("-780.97"); await press(me, "Save"); await moved(); await shows({ "Main account": "−£780.97" }, "overdrawn, from the list"); await shot(me, "accounts-list", { fullPage: true });
  await tap("button", "Edit Main account, −£780.97"); assert.equal(await sheet.getByLabel("In it now").inputValue(), "-780.97"); await sheet.getByLabel("In it now").fill("1250"); await press(me, "Save"); await moved();
  await tap("button", "Edit Backup account, £262.34"); await sheet.getByLabel("In it now").fill("300"); await press(me, "Save"); await moved(); await shows({ "Main account": "£1,250", "Backup account": "£300", "Holiday pot": "£200" }, "savings edited from the list");
  await tap("button", "Edit Backup account, £300"); await sheet.getByLabel("In it now").fill("262.34"); await press(me, "Save"); await moved();
  await tap("link", "Edit salary, received this week £250"); await me.waitForURL(/\/reports#earned$/); await me.getByRole("button", { name: /^Edit Salary/ }).waitFor(); await go(me, "accounts");
  step("every amount in Your accounts can be edited there, and received totals lead to their entries");
  step("the main account’s amount can be edited where it is shown, and that is never spending or salary");
  step("a correction leaves the opening balance and what was received alone, and history can’t be deleted by accident");

  // A payment on each of the last twelve days, whatever month or week they fall in.
  await db.query("update transactions set occurred_on = occurred_on - 40 where kind = 'opening' and user_id = $1", [sam]);
  await db.query("delete from transactions where kind = 'income' and user_id = $1", [sam]);
  const starts = plusDays(-4), daily = Array.from({ length: 12 }, (_, i) => [plusDays(-i), 1000 + i * 137]); // payday is in three days, so this week began four days ago
  for (const [day, cents] of daily) await db.query("insert into transactions (user_id, kind, delta_cents, label, occurred_on) values ($1, 'income', $2, 'Salary', $3)", [sam, cents, day]);
  const total = (keep) => pounds(daily.filter(([day]) => keep(day)).reduce((n, [, cents]) => n + cents, 0));
  await go(me, "");
  if (await me.getByText("Did your pay arrive?").count()) await db.query("update settings set pay_since = $2 where user_id = $1", [sam, today]);
  await go(me, "accounts"); await shows({ "Received this week": total((d) => d >= starts), "Received this month": total((d) => d.slice(0, 7) === today.slice(0, 7)) }, "added up by day");
  step(`weekly and monthly totals come from the same payments (week from ${starts}, today ${today})`);

  await go(me, ""); await me.getByRole("main").getByLabel("What did you buy?").fill("coffee £4.50"); await press(me, "Add spending"); await see(me, "Coffee, £4.50, added.");
  await db.query("insert into goals (user_id, name, target_cents, weekly_cents) values ($1, 'Trip', 90000, 1000)", [sam]);
  await db.query("insert into debts (user_id, name, borrowed_cents, start_cents, payment_cents, first_due) values ($1, 'Card', 50000, 40000, 5000, $2)", [sam, plusDays(20)]);
  await db.query("insert into bills (user_id, name, amount_cents, cadence, first_due) values ($1, 'Phone', 2000, 'monthly', $2)", [sam, plusDays(20)]);
  const records = () => one("select md5(string_agg(t::text, '' order by id)) from transactions t");
  const stored = await records(), signs = async (page) => (await page.locator("main").innerText() + (await page.locator("main [role=img]").evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")).join(" "))));
  const currency = async (label, sign) => { await go(me, "account"); await me.getByLabel("Your currency").selectOption({ label }); await press(me, "Change currency"); await see(me, `Amounts show in ${sign}, for you only.`); };
  for (const [label, sign, not] of [["Indian rupee, ₹", "₹", /[£€$]/], ["Euro, €", "€", /[£₹$]/], ["US dollar, $", "$", /[£₹€]/], ["British pound, £", "£", /[€₹$]/]]) {
    await currency(label, sign);
    for (const p of pages) { await go(me, p); await unfold(me); const text = await signs(me); assert.ok(text.includes(sign), `/${p} shows ${sign}`); assert.doesNotMatch(p === "account" ? "" : text, not, `/${p} shows only ${sign}`); }
    await shot(me, `currency-${sign}`, { fullPage: true });
  }
  assert.equal(await records(), stored, "no record changed");
  await go(me, "reports"); const download = me.waitForEvent("download"); await me.getByRole("link", { name: "Download", exact: true }).click();
  const csv = readFileSync(await (await download).path(), "utf8"); assert.match(csv, /Amount in GBP,From account,To account/); assert.match(csv, /,150\.00,"Backup account","Holiday pot"/);
  step("the currency changes on every screen and back, and no stored number moves");

  const ana = await signIn("ana@example.com"), box = ana.getByRole("dialog");
  await go(ana, "start"); await setUp(ana, { main: "300", pay: async () => { await ana.getByLabel("How often you’re paid").selectOption("monthly"); await ana.getByLabel("Your next payday").fill(plusDays(12)); await ana.getByLabel("Cushion").fill("0"); } });
  await press(ana, "Start tracking"); await at(ana, "/"); await go(ana, "accounts"); await see(ana, "Add a savings account"); assert.equal(await ana.getByRole("button", { name: "Move money" }).count(), 0);
  await press(ana, "Salary received"); await box.getByLabel("What you received").fill("900"); assert.equal(await box.getByText("Which account", { exact: false }).count(), 0, "one account, no question");
  // Someone else's account, sent by hand.
  const theirs = await one("select id from savings where user_id = $1 limit 1", sam);
  await ana.evaluate((id) => { const el = document.createElement("input"); el.type = "hidden"; el.name = "into"; el.value = id; document.querySelector('[name="amount"]').form.append(el); }, theirs);
  await box.getByRole("button", { name: "Save it" }).click(); await see(ana, "Choose the account it went into.");
  await ana.evaluate(() => document.querySelector('input[type="hidden"][name="into"]')?.remove()); await box.getByLabel("What you received").fill("900"); await box.getByRole("button", { name: "Save it" }).click(); await box.waitFor({ state: "detached" });
  await see(ana, "€1,200"); assert.equal(await one("select count(*)::int from transactions where user_id <> $1 and kind = 'income'", sam), 1);
  // Both loading at the same time, over and over.
  const texts = await Promise.all(Array.from({ length: 40 }, async (_, i) => { const [who, sign, other] = i % 2 ? [me, "£", "€"] : [ana, "€", "£"]; const html = (await (await who.request.get(site)).text()).replace(/<script[\s\S]*?<\/script>/g, ""); return html.includes(`${sign}1,`) && !html.includes(other); }));
  assert.ok(texts.every(Boolean), "each person sees only their own currency"); await go(ana, ""); assert.equal(await ana.getByText(/Backup account|Holiday pot/).count(), 0);
  // Saving the pay schedule unchanged must not quietly show, or keep, another one.
  await go(ana, "account"); await press(ana, "Save"); await ana.getByRole("button", { name: "Save", exact: true }).and(ana.locator(":enabled")).waitFor(); await ana.waitForTimeout(500);
  assert.equal(await ana.getByLabel("How often you’re paid").inputValue(), "monthly");
  step("someone with one account is never asked which, can’t reach another person’s, and keeps their own currency");

  const phone = await visitor(phoneSize); await phone.context().addCookies(await me.context().cookies());
  await go(phone, "bills"); await phone.getByRole("button", { name: "Add spending, salary, a transfer or files" }).click(); const pop = phone.getByRole("dialog");
  await pop.getByRole("button", { name: "Salary", exact: true }).click(); await shot(phone, "phone-salary"); await pop.getByRole("button", { name: "Transfer", exact: true }).click(); await shot(phone, "phone-transfer");
  await pop.getByLabel("How much").fill("10"); await pop.getByRole("button", { name: "Move it" }).click(); await pop.waitFor({ state: "detached" });
  await go(phone, "accounts"); await phone.getByRole("button", { name: "Edit Main account", exact: true }).scrollIntoViewIfNeeded(); await shot(phone, "phone-accounts");
  await go(phone, ""); await shot(phone, "phone-overview", { fullPage: true });
  step("on a phone, the middle button also takes salary and transfers");
  await go(me, "admin"); await me.getByRole("button", { name: "Send invite" }).waitFor(); await me.getByLabel("Name").fill("Bo"); await me.getByLabel("Email").fill("bo@example.com"); await press(me, "Send invite");
  await me.getByText("Supabase’s limit of 2 emails an hour is used up.").waitFor(); await shot(me, "admin-limit", { fullPage: true }); assert.match(await me.locator("code").innerText(), /\/welcome#invite\.\w+$/);
  step("past Supabase’s hourly limit, Admin gives the link instead");
}, { code, people, mail: false });

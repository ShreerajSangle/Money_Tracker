// Sets up money, records things, and checks that every screen agrees. Set SHOTS=<folder> for pictures.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { at, join, ownerLink, phoneSize, press, run, setUp, shot, site, step, tab, unfold, visitor } from "./app.mjs";

const pages = ["", "spending", "spending?view=month", "budgets", "budgets?view=year", "bills", "goals", "debts", "accounts", "reports", "account"];
const file = (p) => p.replace("?view=", "-") || "overview";
const plusDays = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(Date.now() + n * 86_400_000);
const today = plusDays(0);
const payday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 3) % 7 || 7; // three days from now
const open = async (page, p) => { await page.goto(`${site}/${p}`); await page.locator("main h1").waitFor(); assert.notEqual(await page.locator("h1").innerText(), "That didn’t load.", `/${p} loads`); };
const see = (page, text) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor();
const balance = async (db) => Number((await db.query("select sum(delta_cents)::int n from transactions")).rows[0].n);
// Waits for the saved result, since the page updates a moment after a press.
const settles = async (read, wanted, what) => { let got; for (let i = 0; i < 60; i++) { got = await read(); if (got === wanted) return; await new Promise((r) => setTimeout(r, 50)); } assert.equal(got, wanted, what); };

await run(170, async (db) => {
  const me = await visitor();
  await join(me, await ownerLink(), "correct horse battery staple");
  for (const p of pages.filter((p) => p !== "account")) { await me.goto(`${site}/${p}`); await at(me, "/start"); }
  await press(me, "Continue"); assert.equal(await me.getByText("Step 1 of 3.").count(), 1, "a currency has to be chosen");
  await me.getByLabel("Your currency").selectOption({ label: "Euro, €" }); await me.getByLabel("In your main account").fill("lots");
  await press(me, "Continue"); await see(me, "Enter amounts as numbers");
  await setUp(me, { main: "620", budgets: { "Eating out & takeaways": "320", Entertainment: "120" }, pay: async () => {
    await me.getByLabel("How often you’re paid").selectOption("weekly"); await me.getByLabel("Payday", { exact: true }).selectOption(String(payday));
    await me.getByLabel("A typical pay").fill("lots"); await me.getByLabel("Cushion").fill("100");
  } });
  await press(me, "Start tracking"); await me.getByRole("alert").filter({ visible: true }).first().waitFor();
  await press(me, "Back"); assert.equal(await me.getByLabel("Eating out & takeaways").inputValue(), "320", "typing is kept after a mistake"); await press(me, "Continue");
  await me.getByLabel("How often you’re paid").selectOption("weekly"); await me.getByLabel("Payday", { exact: true }).selectOption(String(payday)); await me.getByLabel("A typical pay").fill("450"); await me.getByLabel("Cushion").fill("100");
  await press(me, "Start tracking"); await at(me, "/");
  await see(me, "You can spend €173 a day."); // (620 − 100) ÷ 3
  await shot(me, "empty-overview", { fullPage: true });
  for (const p of pages.slice(1)) { await open(me, p); await shot(me, `empty-${file(p)}`, { fullPage: true }); }
  step("setup keeps what was typed, and every empty screen opens");

  await me.goto(site);
  const quick = me.getByRole("main").getByLabel("What did you buy?");
  await quick.fill("coffee"); await press(me, "Add spending"); await see(me, "Write what it was and how much");
  await quick.fill("coffee 4.50"); await me.getByRole("main").getByText("Eating out & takeaways", { exact: true }).first().click(); await press(me, "Add spending");
  await see(me, "You can spend €171 a day.");
  await quick.fill("Coffee 3,50"); await press(me, "Add spending");
  await settles(() => balance(db), 61200, "two coffees");
  assert.equal((await db.query("select count(*)::int n from transactions where category_id is not null")).rows[0].n, 2, "the second coffee remembers its budget");
  await me.goto(`${site}/spending`); await see(me, "€8 spent this week.");
  await me.goto(`${site}/budgets`); await see(me, "€432 left this month.");
  await me.goto(`${site}/reports`); await me.getByText("See all 2 payments").click(); await see(me, "Coffee");
  step("coffee 4.50 reaches Overview, Spending, Budgets and Reports");

  await me.goto(`${site}/spending`);
  await press(me, "Edit Coffee").catch(async () => me.getByRole("button", { name: "Edit Coffee" }).first().click());
  await me.getByRole("dialog").getByLabel("Name").fill("Lunch"); await me.getByRole("dialog").getByLabel("Amount").fill("12.50"); await press(me, "Save");
  await me.getByRole("dialog").waitFor({ state: "detached" });
  await settles(() => balance(db), 60300, "edited");
  await me.getByLabel("Budget for Lunch").selectOption({ label: "Entertainment" });
  await settles(async () => (await db.query("select c.name from transactions t join categories c on c.id = t.category_id where label = 'Lunch'")).rows[0].name, "Entertainment");
  await me.getByLabel("Search payments by name").fill("lun"); await press(me, "Search"); await me.waitForURL(/q=lun/); await me.getByRole("button", { name: "Edit Lunch" }).waitFor();
  assert.equal(await me.getByRole("button", { name: /^Edit / }).count(), 1, "search finds one");
  await me.evaluate(() => { window.__ask = true; }); await press(me, "Delete Lunch");
  const ask = me.getByRole("alertdialog"); await ask.getByText("Delete Lunch").waitFor(); await shot(me, "confirm"); await ask.getByRole("button", { name: "Cancel" }).click(); await ask.waitFor({ state: "detached" });
  assert.equal(await balance(db), 60300, "Cancel changes nothing"); await me.evaluate(() => { window.__ask = false; });
  await press(me, "Delete Lunch"); await see(me, "Deleted."); await see(me, "No payments match.");
  await settles(() => balance(db), 61550, "deleted"); // only the €4.50 coffee is left
  step("payments can be edited, moved, searched and deleted");

  await me.goto(`${site}/budgets`);
  await me.getByRole("button", { name: "Eating out & takeaways: €10 more a month" }).click(); await me.getByRole("button", { name: "Eating out & takeaways: €10 more a month" }).click();
  await settles(async () => Number((await db.query("select limit_cents::int n from categories where name = 'Eating out & takeaways'")).rows[0].n), 34000, "two quick presses");
  await see(me, "€455.50 left this month.");
  await press(me, "Move €10"); await see(me, "with €10 moved in");
  await see(me, "€455.50 left this month.");
  step("limits change by €10, and moving money between budgets keeps the total");

  await me.goto(`${site}/bills`); await press(me, "Add a bill");
  const sheet = me.getByRole("dialog");
  await sheet.getByLabel("Name").fill("Internet"); await sheet.getByLabel("Amount").fill("40"); await sheet.getByLabel("Next due").fill(plusDays(2)); await press(me, "Add bill");
  await see(me, "€40 of bills before payday."); await see(me, "You have enough.");
  await me.goto(site); await see(me, "You can spend €158 a day."); // (615.50 − 40 − 100) ÷ 3
  await me.getByRole("button", { name: "Mark Internet, €40, as paid" }).click();
  await settles(() => balance(db), 57550, "bill paid");
  await see(me, "You can spend €158 a day.");
  await me.goto(`${site}/bills`); await see(me, "No bills before payday.");
  await press(me, "Undo paying Internet"); await see(me, "€40 of bills before payday.");
  await settles(() => balance(db), 61550, "bill undone");
  step("a bill is set aside, paid without changing what’s safe to spend, and undone");

  await me.goto(`${site}/goals`); await press(me, "Add a goal");
  await sheet.getByLabel("What for").fill("Lisbon trip"); await sheet.getByLabel("How much").fill("900"); await sheet.getByLabel("Each week").fill("40"); await press(me, "Add goal");
  await see(me, "€900 left to save.");
  await me.goto(site); await see(me, "You can spend €145 a day."); // €40 less to spend
  await me.goto(`${site}/goals`); await press(me, "Save €40 for Lisbon trip"); await settles(() => balance(db), 57550, "goal funded");
  await me.goto(site); await see(me, "You can spend €145 a day.");
  await me.goto(`${site}/debts`); await press(me, "Add a debt");
  await sheet.getByLabel("Name").fill("Credit card"); await sheet.getByLabel("Owed now").fill("300"); await sheet.getByLabel("Borrowed in all").fill("500"); await sheet.getByLabel("Interest a year, %").fill("19,9");
  await sheet.getByLabel("Each payment").fill("25"); await sheet.getByLabel("Next payment").fill(plusDays(1)); await press(me, "Add debt");
  await see(me, "€300 left to pay off.");
  await me.goto(site); await see(me, "You can spend €136 a day."); // €25 less
  await me.goto(`${site}/debts`); await press(me, "Mark Credit card, €25, as paid"); await see(me, "€275 left to pay off.");
  await press(me, "Undo paying Credit card"); await see(me, "€300 left to pay off.");
  step("goals and debts are held back, funded and undone");

  // The one-press versions ask first, and do every one of them or none.
  const count = async (kind) => (await db.query("select count(*)::int n from transactions where kind = $1", [kind])).rows[0].n;
  const goalsBefore = await count("goal"), held = await balance(db);
  await db.query("insert into goals (user_id, name, icon, color, target_cents, weekly_cents) select user_id, 'Bike', 'gift', 'moss', 20000, 1500 from members");
  await me.goto(`${site}/goals`); await me.evaluate(() => { window.__ask = true; }); await press(me, "Save it all now");
  await me.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click(); assert.equal(await count("goal"), goalsBefore, "Cancel saves nothing"); await me.evaluate(() => { window.__ask = false; });
  await press(me, "Save it all now"); await settles(() => balance(db), held - 1500, "only what is still due is saved"); await see(me, "Saved for now");
  await db.query("insert into debts (user_id, name, borrowed_cents, start_cents, yearly_rate, payment_cents, first_due) select user_id, 'Sofa', 60000, 30000, 0, 5000, $1 from members", [plusDays(9)]);
  await me.goto(`${site}/debts`); await press(me, "Pay all now, €75"); await settles(() => balance(db), held - 9000, "both debts are paid"); await see(me, "€525 left to pay off.");
  await me.getByRole("button", { name: "Sofa: €5 more a payment" }).click(); await settles(async () => Number((await db.query("select payment_cents::int n from debts where name = 'Sofa'")).rows[0].n), 5500, "a payment can be changed in place");
  step("every goal can be saved for and every debt paid in one press, after asking");

  // A goal's photo is stored privately, shown, changed and removed with the goal.
  const photo = await me.screenshot(), files = async () => (await db.query("select count(*)::int n from storage.objects")).rows[0].n, had = await files();
  const choose = async () => { await me.goto(`${site}/goals`); await press(me, "Edit Bike"); await me.getByRole("dialog").locator('input[name="picture"]').setInputFiles({ name: "bike.png", mimeType: "image/png", buffer: photo }); await me.waitForFunction(() => [...document.querySelectorAll('input[type="file"]')].every((el) => el.checkValidity())); await press(me, "Save"); await me.getByRole("dialog").waitFor({ state: "detached" }); };
  await choose(); await settles(files, had + 1, "one photo stored");
  const seen = await me.locator('main img[src*="/picture"]').first().getAttribute("src"), got = await me.request.get(site + seen);
  assert.equal(got.status(), 200); assert.equal(got.headers()["content-type"], "image/jpeg"); assert.equal(got.headers()["cache-control"], "private, no-store");
  const stranger = await visitor(); assert.notEqual((await stranger.request.get(site + seen, { maxRedirects: 0 })).status(), 200, "nobody signed out can open it"); await stranger.context().close();
  await choose(); await settles(files, had + 1, "the old photo is deleted when a new one comes"); assert.notEqual(await me.locator('main img[src*="/picture"]').first().getAttribute("src"), seen, "the address changes with the photo");
  await shot(me, "goal-photo", { fullPage: true });
  await press(me, "Edit Bike"); await press(me, "Delete Bike"); await settles(files, had, "the photo goes with its goal");
  await db.query("delete from transactions where label in ('Bike', 'Sofa') or (label = 'Credit card' and kind = 'debt')"); await db.query("delete from debts where name = 'Sofa'");
  step("a goal can have a private photo, and it is deleted with the goal");

  // Pretend the account was opened eleven weeks ago, so paydays have gone by.
  await db.query("update transactions set occurred_on = occurred_on - 77 where kind = 'opening'");
  await db.query("update settings set pay_since = pay_since - 77");
  await db.query(`insert into transactions (user_id, kind, delta_cents, label, payday_on, occurred_on)
    select m.user_id, 'income', 45000 + n * 500, 'Pay', $1::date + 3 - 7 * n, $1::date + 3 - 7 * n from members m, generate_series(2, 11) n`, [today]);
  await me.goto(site); await see(me, "Did your pay arrive?");
  const before = await balance(db);
  await me.getByLabel("What you received").fill("437.20"); await shot(me, "payday"); await press(me, "Add my salary");
  await settles(() => balance(db), before + 43720, "pay counted once confirmed");
  await quick.waitFor();
  step("pay counts only once it is confirmed");

  // Ten weeks of known habits: Saturday shops, small coffees, the odd night out.
  await db.query(`
    insert into categories (user_id, name, icon, color, limit_cents, position)
      select user_id, v.* from members, (values ('Transport', 'train', 'midnight', 12000, 3), ('Home', 'house', 'moss', 10000, 4), ('Groceries', 'basket', 'clay', 9000, 5)) v`);
  await db.query(`
    insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on)
    select c.user_id, 'spending', -v.cents, v.label, c.id, d::date from generate_series($1::date - 76, $1::date, '1 day') d
      join (values (6, 'Eating out & takeaways', 5200, 'Tesco'), (1, 'Eating out & takeaways', 380, 'Coffee'), (3, 'Eating out & takeaways', 380, 'Coffee'), (4, 'Eating out & takeaways', 420, 'Coffee'), (5, 'Entertainment', 1800, 'Cinema'), (1, 'Transport', 2050, 'Leap card'), (7, 'Home', 1150, 'Dealz')) v (dow, budget, cents, label)
        on extract(isodow from d) = v.dow join categories c on c.name = v.budget`, [today]);
  await db.query(`insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on) select user_id, 'spending', -1700, 'Fruit and veg', id, $1::date from categories where name = 'Groceries'`, [today]);
  await db.query(`insert into bills (user_id, name, icon, color, amount_cents, cadence, first_due) select user_id, v.name, v.icon, v.color, v.cents, 'monthly', $1::date + v.days from members,
    (values ('Phone', 'phone', 'sage', 2800, 5), ('Music', 'music', 'clay', 1099, 9), ('Gym', 'dumbbell', 'moss', 3200, 16)) v (name, icon, color, cents, days)`, [today]);
  await db.query(`insert into transactions (user_id, kind, delta_cents, label, bill_id, due_on, occurred_on) select user_id, 'bill', -amount_cents, name, id, (first_due - interval '1 month')::date, (first_due - interval '1 month')::date from bills where name <> 'Internet'`);
  await db.query("update bills set first_due = (first_due - interval '1 month')::date where name <> 'Internet'");
  await db.query("insert into goals (user_id, name, icon, color, target_cents, already_saved_cents, weekly_cents) select user_id, 'Rainy day', 'umbrella', 'moss', 60000, 53000, 1000 from members");
  await me.goto(`${site}/reports`); await me.getByText("More about your habits").click(); await see(me, "Saturdays cost most"); await see(me, "Tesco"); await see(me, "Your week in a sentence");
  await me.goto(`${site}/spending`); await see(me, "than usual by"); await press(me, "Delete Fruit and veg").catch(() => {});
  await db.query("delete from transactions where label = 'Fruit and veg'");
  await db.query(`insert into transactions (user_id, kind, delta_cents, label, category_id, occurred_on) select user_id, 'spending', -1700, 'Fruit and veg', id, $1::date from categories where name = 'Groceries'`, [today]);
  await me.goto(`${site}/reports`); await unfold(me); await see(me, "You spent €17 more than usual on groceries");
  step("known habits produce the right findings");

  await me.goto(`${site}/reports`);
  const download = me.waitForEvent("download"); await me.getByRole("link", { name: "Download", exact: true }).click();
  assert.equal((await download).suggestedFilename(), "money.csv");
  assert.equal((await db.query("select count(*)::int n from activity_log where kind = 'downloaded'")).rows[0].n, 1);
  step("a download works with a fresh code, and is logged");

  // Everything optional switched on, so the width checks below see the fullest screens.
  await db.query("insert into savings (user_id, name, start_cents) select user_id, n, 40000 from members, (values ('Backup account'), ('Holiday pot')) v (n)");
  await db.query("insert into categories (user_id, name, icon, color, limit_cents, period, position) select user_id, 'Travel', 'plane', 'sage', 120000, 'yearly', 9 from members");
  await db.query("insert into transactions (user_id, kind, delta_cents, label, savings_id, occurred_on) select user_id, 'savings', -10000, name, id, $1 from savings", [today]);
  await db.query("insert into transactions (user_id, kind, delta_cents, label, total_cents, people, occurred_on) select user_id, 'spending', -2500, 'Electricity', 10000, 4, $1 from members", [today]);
  await db.query("insert into transactions (user_id, kind, delta_cents, label, shared_id, occurred_on) select user_id, 'lent', -7500, label, id, $1 from transactions where label = 'Electricity'", [today]);

  const dump = process.env.DUMP;
  const misfits = [];
  await Promise.all([[320, 390], [768, 1024], [1280, 1920]].map(async (widths) => { const at = await tab(me.context()); for (const width of widths) {
    await at.setViewportSize({ width, height: 900 });
    for (const p of pages) {
      await open(at, p); await unfold(at); // what is folded away has to fit too
      const cut = await at.evaluate(() => [...document.querySelectorAll("main :is(dd, .amount)")].filter((el) => el.getClientRects().length && (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline" || el.getBoundingClientRect().right > (el.closest(".card") ?? document.body).getBoundingClientRect().right + 1)).map((el) => el.textContent));
      if (cut.length) misfits.push(`/${p} at ${width} cuts off: ${cut}`);
      const wide = await at.evaluate(() => [...document.querySelectorAll("main *")].filter((el) => !el.closest("svg, .overflow-x-auto, .sr-only, .water-wave") && !el.matches(".sr-only") && el.getClientRects().length && el.getBoundingClientRect().right > innerWidth + 1).map((el) => `${el.tagName}.${el.className}`).slice(0, 3));
      if (wide.length) misfits.push(`/${p} at ${width} runs off: ${wide}`);
      // Text pushed down to almost no width is still "there", but nobody can read it.
      const squeezed = await at.evaluate(() => [...document.querySelectorAll("main *")].filter((el) => !el.closest("svg, .sr-only, option") && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 3) && el.getClientRects().length && el.getBoundingClientRect().width < 30 && el.getBoundingClientRect().height > 1.6 * parseFloat(getComputedStyle(el).lineHeight)).map((el) => el.textContent.slice(0, 40)));
      if (squeezed.length) misfits.push(`/${p} at ${width} is squeezed: ${squeezed}`);
    }
  } await at.close(); }));
  assert.deepEqual(misfits, []);
  step("nothing runs off the side or gets squeezed, from 320 to 1920 wide");

  await me.setViewportSize({ width: 1440, height: 900 });
  for (const theme of ["light", "dark"]) {
    for (const p of pages) {
      await open(me, p); await shot(me, `${theme}-${file(p)}`, { fullPage: true });
      if (dump) {
        mkdirSync(dump, { recursive: true });
        writeFileSync(`${dump}/${theme}-${file(p)}.html`, await me.evaluate(async () => {
          const css = (await Promise.all([...document.querySelectorAll('link[rel="stylesheet"]')].map(async (l) => (await fetch(l.href)).text()))).join("\n");
          const copy = document.documentElement.cloneNode(true);
          copy.querySelectorAll("script, link").forEach((el) => el.remove());
          return `<!doctype html>${copy.outerHTML.replace("</head>", () => `<style>${css}</style></head>`)}`;
        }));
      }
    }
    await me.goto(`${site}/account`); await press(me, "Switch light or dark"); await me.locator(`html[data-theme="${theme === "light" ? "dark" : "light"}"]`).waitFor();
  }
  const phone = await visitor(phoneSize);
  await phone.context().addCookies(await me.context().cookies());
  for (const p of pages) { await open(phone, p); await shot(phone, `phone-${file(p)}`, { fullPage: true }); }
  await phone.goto(`${site}/bills`); await phone.getByRole("button", { name: "Add spending, salary, a transfer or files" }).click();
  await phone.getByRole("dialog").waitFor(); await phone.keyboard.type("bus 2"); // the box is ready without another tap
  await shot(phone, "phone-add");
  await phone.getByRole("dialog").getByRole("button", { name: "Add spending" }).click(); await phone.getByRole("dialog").waitFor({ state: "detached" });
  await phone.getByRole("button", { name: "Menu", exact: true }).click(); await shot(phone, "phone-more"); await phone.getByRole("dialog").getByRole("link", { name: "Goals" }).click(); await at(phone, "/goals");
  await phone.getByRole("dialog").waitFor({ state: "detached" });
  await phone.getByRole("link", { name: "Spending" }).click(); await at(phone, "/spending"); await see(phone, "Bus");
  step("on a phone, the middle button adds spending from any screen");
});

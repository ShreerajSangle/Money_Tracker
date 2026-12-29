// Weekly pay added up by the month, savings with rent, shared costs with receipts, and people paid in other ways.
import assert from "node:assert/strict";
import { at, press, run, setUp, shot, site, step, visitor } from "./app.mjs";

const password = "correct horse battery staple", code = "123456";
const people = [{ name: "Sam", role: "owner", email: "sam@example.com", password }, { name: "Ana", role: "member", email: "ana@example.com", password }];
const plusDays = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Dublin" }).format(Date.now() + n * 86_400_000);
const today = plusDays(0), month = `${today.slice(0, 7)}-01`;
const lastMonth = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
const euro = (cents) => new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
const see = (page, text) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor();
const go = async (page, p) => { await page.goto(`${site}/${p}`); await page.locator("main h1").waitFor(); };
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
  const balance = () => one("select coalesce(sum(delta_cents), 0)::int from transactions where user_id = $1", sam);
  const me = await signIn("sam@example.com"), sheet = me.getByRole("dialog");
  await go(me, "start");
  await setUp(me, { main: "2000", budgets: { "Eating out & takeaways": "300", Groceries: "200" }, pay: async () => {
    await me.getByLabel("How often you’re paid").selectOption("weekly");
    await me.getByLabel("Payday", { exact: true }).selectOption(String((new Date(`${today}T00:00:00Z`).getUTCDay() + 3) % 7 || 7));
    await me.getByLabel("Cushion").fill("0");
  } });
  await press(me, "Start tracking"); await at(me, "/");
  // As if it was set up well before last month.
  await db.query("update transactions set occurred_on = ($1 || '-01')::date - 40 where kind = 'opening'", [lastMonth]);

  // Five weekly payments of different sizes, all in one month.
  const pays = [["01", 40000], ["08", 45050], ["15", 38025], ["22", 51200], ["28", 43310]], earned = pays.reduce((n, p) => n + p[1], 0);
  const addPay = async (cents, day, more = async () => {}) => {
    const before = await balance();
    await press(me, "Salary received"); await sheet.getByLabel("What you received").fill(String(cents / 100)); await sheet.getByLabel("Day it arrived").fill(day); await more();
    await sheet.getByRole("button", { name: "Save it" }).click(); await sheet.waitFor({ state: "detached" });
    return before;
  };
  await go(me, `reports?month=${lastMonth}-01`);
  for (const [day, cents] of pays) { const before = await addPay(cents, `${lastMonth}-${day}`); await settles(balance, before + cents, `pay on the ${day}`); }
  await go(me, `reports?month=${lastMonth}-01`);
  const earnedBox = me.getByRole("region", { name: "Earned", exact: true });
  await earnedBox.getByRole("img", { name: euro(earned), exact: true }).waitFor();
  assert.equal(await earnedBox.getByRole("listitem").count(), 5, "each payment is listed");
  // Paydays more than 55 days back are never asked about, which late in a month includes the 1st of the last one.
  assert.equal(await one("select count(distinct payday_on)::int from transactions where kind = 'income'"), pays.filter(([day]) => `${lastMonth}-${day}` >= plusDays(-55)).length, "each one answers for its own payday");
  // Correct one of them, then move it to the 1st of this month.
  await earnedBox.getByRole("button", { name: /^Edit Salary/ }).first().click();
  await sheet.getByLabel("What you received").fill("440"); await sheet.getByLabel("Day it arrived").fill(month); await press(me, "Save"); await sheet.waitFor({ state: "detached" });
  await earnedBox.getByRole("img", { name: euro(earned - 43310), exact: true }).waitFor();
  await go(me, "reports"); await earnedBox.getByRole("img", { name: "€440", exact: true }).waitFor();
  await shot(me, "report", { fullPage: true });
  await earnedBox.getByRole("button", { name: /^Delete Salary/ }).click(); await see(me, "Nothing yet. Add your salary when it arrives.");
  step("five different weekly payments add up in their month, and pay on the 1st counts in the new one");

  // The savings table from the plan: four moves of €100, €380 back for rent, then rent.
  await go(me, "accounts"); await press(me, "Add a savings account");
  await sheet.getByLabel("Name").fill("Backup account"); await sheet.getByLabel("In it now").fill("0"); await press(me, "Add account"); await sheet.waitFor({ state: "detached" });
  const start = await balance(), left = me.getByRole("region", { name: "In Backup account" });
  const move = async (euros, back) => { if (!(await sheet.count())) await press(me, "Move money"); if (back) await me.getByLabel("From", { exact: true }).selectOption({ label: "Backup account" }); await me.getByLabel("How much", { exact: true }).fill(String(euros)); await press(me, "Move it"); };
  for (let i = 1; i <= 4; i++) { await move(100); await settles(balance, start - 10000 * i, "moved to savings"); await left.getByRole("img", { name: euro(10000 * i), exact: true }).waitFor(); }
  await go(me, "bills"); await me.getByRole("button", { name: "Add a bill" }).first().click(); await sheet.getByLabel("Name").fill("Rent"); await sheet.getByLabel("Amount").fill("380"); await sheet.getByLabel("Next due").fill(plusDays(2));
  await sheet.getByLabel("Where you keep money for it").selectOption({ label: "In Backup account" }); await press(me, "Add bill"); await sheet.waitFor({ state: "detached" });
  await see(me, "€380 more is in savings"); await go(me, "accounts"); await see(me, "Rent needs €380");
  await go(me, ""); await see(me, `You can spend ${euro(Math.floor((start - 40000) / 300) * 100)} a day.`); // rent isn't held back twice
  await go(me, "accounts"); await move(500, true); await see(me, "There is €400 in Backup account.");
  await move(380, true); await settles(balance, start - 2000, "moved back for rent"); await left.getByRole("img", { name: "€20", exact: true }).waitFor();
  await sheet.waitFor({ state: "detached" }); await go(me, "bills"); await me.getByRole("button", { name: "Mark Rent, €380, as paid" }).first().click(); await settles(balance, start - 40000, "rent paid");
  await shot(me, "savings", { fullPage: true });
  const spent = me.getByRole("region", { name: "Spent", exact: true });
  await go(me, "reports"); await spent.getByRole("img", { name: "€380", exact: true }).waitFor(); await see(me, "You also moved €20 into savings"); await see(me, "Nothing yet. Add your salary when it arrives.");
  await go(me, "bills"); await press(me, "Undo paying Rent"); await settles(balance, start - 2000, "rent undone");
  await go(me, "accounts"); await press(me, "Undo €380, Backup account to Main account"); await settles(balance, start - 40000, "transfer undone"); await left.getByRole("img", { name: "€400", exact: true }).waitFor();
  step("savings: €400 in, €380 back for rent, €20 left, spent once, and every step undone");

  await press(me, "Add a savings account"); await sheet.getByLabel("Name").fill("Holiday pot"); await sheet.getByLabel("In it now").fill("50"); await press(me, "Add account"); await sheet.waitFor({ state: "detached" });
  await go(me, "reports");
  const before = await addPay(45000, today, async () => { await sheet.getByLabel("Move some to savings").fill("100"); await sheet.getByLabel("Which savings account").selectOption({ label: "Holiday pot" }); });
  await settles(balance, before + 35000, "pay less the part saved");
  await go(me, "accounts"); await me.getByRole("region", { name: "In Holiday pot" }).getByRole("img", { name: "€150", exact: true }).waitFor(); await left.getByRole("img", { name: "€400", exact: true }).waitFor();
  step("two savings accounts stay apart, and pay can go partly to one of them");

  // The sharing table from the plan, both ways round.
  const main = sheet, what = main.getByLabel("What did you buy?"), bank = await balance();
  const buy = async (text) => { await go(me, "spending"); await me.getByRole("button", { name: "Add a payment" }).first().click(); await what.fill(text); };
  await buy("electricity 100"); await main.getByText("Share this cost").click(); await main.getByText("Equally", { exact: true }).click();
  assert.equal(await main.getByLabel("How many people, counting you").inputValue(), "", "no household size is assumed");
  await main.getByLabel("How many people, counting you").fill("4"); await main.getByText("Someone else", { exact: true }).click();
  await see(me, "Your share is €25 of €100."); await press(me, "Add spending"); await settles(balance, bank - 2500, "only the share left the bank");
  await see(me, "your share of €100"); await see(me, "€25 spent this week.");
  assert.equal(await me.getByText("Owed to you").count(), 0);
  await buy("gas 100"); await main.getByText("Share this cost").click(); await main.getByText("Equally", { exact: true }).click();
  assert.equal(await main.getByLabel("How many people, counting you").inputValue(), "4", "the last household size is offered");
  await main.getByText("I paid it all").click(); await see(me, "The other €75 will be owed to you.");
  // A real picture, made smaller on the device before it is sent.
  const picture = await me.screenshot();
  await main.getByLabel("Photo or PDF of the bill").setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: picture });
  // The form waits for the smaller copy, so the test does too.
  await me.waitForFunction(() => [...document.querySelectorAll('input[type="file"]')].every((el) => el.checkValidity()));
  await press(me, "Add spending"); await settles(balance, bank - 12500, "the whole bill left the bank"); await see(me, "€50 spent this week.");
  await see(me, "€75 still owed, of €100"); await shot(me, "owed", { fullPage: true });
  const owed = () => one("select coalesce(sum(owed_cents), 0)::int from owed_to_me");
  const payBack = async (euros) => { await press(me, "Record money back for Gas"); await sheet.getByLabel("How much came back").fill(String(euros)); await press(me, "Record it"); };
  await payBack(80); await see(me, "Only €75 is still owed"); await sheet.getByLabel("How much came back").fill("30"); await press(me, "Record it"); await sheet.waitFor({ state: "detached" }); await settles(owed, 4500, "part paid");
  await payBack(45); await sheet.waitFor({ state: "detached" }); await settles(owed, 0, "all paid back"); await settles(balance, bank - 5000, "back to two shares");
  await press(me, "Undo €45 back for Gas"); await settles(owed, 4500, "repayment undone");
  await go(me, "reports"); await see(me, "€50"); await spent.getByRole("img", { name: "€50", exact: true }).waitFor(); await earnedBox.getByRole("img", { name: "€450", exact: true }).waitFor();
  step("shared costs count only your share, whoever paid, and money back isn’t income");

  await go(me, "spending"); await press(me, "Edit Gas"); await sheet.getByLabel("Amount").fill("20"); await press(me, "Save"); await see(me, "You’ve been paid back more than this would leave owing");
  await sheet.getByLabel("Amount").fill("100.01"); await sheet.getByLabel("How many people, counting you").fill("3"); await press(me, "Save"); await sheet.waitFor({ state: "detached" });
  await settles(async () => JSON.stringify((await db.query("select kind, delta_cents::int from transactions where label = 'Gas' order by kind")).rows.map((r) => r.delta_cents)), "[-6667,3000,-3334]", "no cent is lost");
  step("€100.01 between three loses no cent, and an edit corrects what is owed");

  const receipt = await me.getByRole("link", { name: "Receipt for Gas" }).getAttribute("href");
  const file = await me.request.get(site + receipt), bytes = await file.body();
  assert.equal(file.status(), 200); assert.equal(file.headers()["content-type"], "image/jpeg"); assert.equal(file.headers()["cache-control"], "private, no-store"); assert.ok(bytes[0] === 0xff && bytes[1] === 0xd8, "sent as a fresh JPEG");
  const upload = async (name, buffer, wanted) => {
    await buy("bin tax 9"); await main.getByLabel("Photo or PDF of the bill").setInputFiles({ name, mimeType: "application/pdf", buffer });
    if (wanted !== "over 4 MB") await press(me, "Add spending");
    await see(me, wanted);
  };
  await upload("web-page.pdf", Buffer.from("<html><script>alert(1)</script></html>"), "Add a photo or a PDF.");
  await upload("huge.pdf", Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(4.2 * 1024 * 1024)]), "over 4 MB");
  assert.equal(await one("select count(*)::int from transactions where label = 'Bin tax'"), 0, "nothing is saved with a refused file");
  await upload("bill.pdf", Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(3.9 * 1024 * 1024)]), "Bin tax, €9, added.");
  const pdf = await me.request.get(site + await me.getByRole("link", { name: "Receipt for Bin tax" }).getAttribute("href"));
  assert.match(pdf.headers()["content-disposition"], /^attachment/); assert.equal((await pdf.body()).length, 3.9 * 1024 * 1024 + 9 | 0);

  // Another person: paid with no fixed payday, living alone, no savings.
  const ana = await signIn("ana@example.com");
  await go(ana, "start"); await setUp(ana, { main: "300", pay: async () => { await ana.getByLabel("How often you’re paid").selectOption("irregular"); await ana.getByLabel("Cushion").fill("0"); } }); await press(ana, "Start tracking"); await at(ana, "/");
  for (const path of [receipt, receipt.replace(/.{4}$/, "0000"), "/receipts/not-an-id"]) assert.equal((await ana.request.get(site + path)).status(), 404, "someone else’s receipt");
  const stranger = await visitor(); await stranger.goto(site + receipt); assert.equal(new URL(stranger.url()).pathname, "/sign-in");
  step("receipts open only for their owner, and wrong or oversized files are refused");

  await press(me, "Delete Bin tax"); await settles(() => one("select count(*)::int from storage.objects"), 1, "its file goes too");
  await press(me, "Delete Gas"); await settles(balance, bank - 2500, "everything linked to it is undone"); await settles(() => one("select count(*)::int from storage.objects"), 0, "and its photo");
  step("deleting a shared cost undoes the loan, the repayments and the file");

  // A repeating bill, paid for everyone.
  await go(me, "bills"); await me.getByRole("button", { name: "Add a bill" }).first().click(); await sheet.getByLabel("Name").fill("Internet"); await sheet.getByLabel("Amount").fill("60"); await sheet.getByText("Share this cost").click(); await sheet.getByText("Equally", { exact: true }).click();
  await sheet.getByLabel("How many people, counting you").fill("3"); await sheet.getByText("The full bill").click(); await sheet.getByLabel("Next due").fill(plusDays(1)); await press(me, "Add bill"); await sheet.waitFor({ state: "detached" });
  await me.getByRole("button", { name: "Mark Internet, €60, as paid" }).first().click(); await settles(balance, bank - 8500, "the full bill left the bank"); await settles(owed, 4000, "two shares are owed");
  // Week, month and report all read the same records.
  const everyday = -(await one("select sum(delta_cents)::int from transactions where user_id = $1 and kind = 'spending' and occurred_on >= $2", sam, month));
  await go(me, "spending"); await see(me, `${euro(everyday)} spent this week.`);
  await me.getByRole("link", { name: "This month" }).click(); await see(me, `${euro(everyday)} spent this month.`); await see(me, `${euro(everyday + 2000)} in all`); await shot(me, "spending-month", { fullPage: true });
  await go(me, "reports"); await spent.getByRole("img", { name: euro(everyday + 2000), exact: true }).waitFor();
  step("Spending by week, by month and the report agree, with a shared bill counted at one share");

  await go(me, "budgets"); await see(me, "€500 left this month."); await press(me, "Add a budget");
  await sheet.getByLabel("Name").fill("Travel"); await sheet.getByText("Year", { exact: true }).click(); await sheet.getByLabel("Limit").fill("1200"); await press(me, "Add budget"); await sheet.waitFor({ state: "detached" });
  await buy("train to cork 60"); await main.getByText("Travel", { exact: true }).first().click(); await press(me, "Add spending"); await see(me, "Train to cork, €60, added.");
  await go(me, "budgets"); await see(me, "€500 left this month."); await see(me, "Your pace");
  await me.getByRole("link", { name: "Yearly budget" }).click(); await see(me, "€1,140 left this year."); await see(me, "Your pace"); await shot(me, "yearly", { fullPage: true });
  step("a monthly and a yearly budget each keep their own total and pace");

  await see(ana, "A new week in"); await go(ana, "spending"); await see(ana, "Nothing spent this week."); assert.equal(await ana.getByText("Owed to you").count(), 0);
  for (const p of ["", "bills", "reports", "goals"]) { await go(ana, p); assert.equal(await ana.getByText("Did your pay arrive?").count(), 0); assert.equal(await ana.getByText(/Rent|Gas|Backup account/).count(), 0, `/${p} shows nothing of Sam’s`); }
  await shot(ana, "irregular", { fullPage: true });
  const year = +today.slice(0, 4);
  for (const [cadence, next] of [["monthly", `${year + 1}-01-31`], ["four-weekly", plusDays(20)], ["fortnightly", plusDays(9)]]) {
    await go(ana, "account"); await ana.getByLabel("How often you’re paid").selectOption(cadence); await ana.getByLabel("Your next payday").fill(next); await ana.getByLabel("A typical pay").fill("900");
    await ana.getByRole("button", { name: /^Save/ }).first().click(); await settles(() => one("select pay_cadence from settings where user_id <> $1", sam), cadence, cadence);
    for (const p of ["", "bills", "spending?view=month", "budgets", "reports"]) await go(ana, p);
    await go(ana, ""); await see(ana, "Payday in"); assert.equal(await ana.getByText("Did your pay arrive?").count(), 0, "a new schedule doesn’t ask about the past");
  }
  step("irregular, monthly, four-weekly and fortnightly pay all work, without savings or sharing in the way");
}, { code, people });

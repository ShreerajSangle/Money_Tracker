import { describe, expect, it } from "vitest";
import { addDays, addMonths, daysBetween, MONDAY, paydayAfter, paydaysBetween, paydaysIn, todayIn, weekday, weekStart, type PaySchedule } from "@/lib/money/dates";
import { DotNumber } from "@/components/dot-number";
import { toCsv } from "@/lib/money/csv";
import { currencyCodes, moneyIn } from "@/lib/money/format";
import { parseAmount, parseBalance, parseQuickAdd } from "@/lib/money/parse";
import { afterSavings, duesBefore, forecast, goalStillToFund, heldFor, history, nextDue, pace, payOff, paydaysToGoal, safeToSpend, scaleParts, shareOf, transferOf, type Repeating } from "@/lib/money/plan";

const FRI: PaySchedule = { cadence: "weekly", anchor: "2026-01-09" };
const bill = (over: Partial<Repeating> = {}): Repeating => ({ id: "b", name: "Internet", cents: 4000, cadence: "monthly", firstDue: "2026-12-28", lastDue: null, ...over });

describe("calendar", () => {
  it("handles month ends, leap years and clock changes", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30"); // clocks go forward on the 29th
    expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2); // clocks go back on the 25th
  });
  it("uses the day where the person is", () => {
    expect(todayIn("Europe/Dublin", new Date("2026-07-01T23:30:00Z"))).toBe("2026-07-02");
    expect(todayIn("Europe/Dublin", new Date("2026-12-24T23:30:00Z"))).toBe("2026-12-24");
  });
  it("finds paydays", () => {
    expect(weekday("2026-12-25")).toBe(5);
    expect(weekStart("2026-12-24", 5)).toBe("2026-12-18");
    expect(weekStart("2026-12-25", 5)).toBe("2026-12-25");
    expect(paydaysIn("2026-11-28", "2026-12-28", FRI)).toBe(4);
    expect(paydaysIn("2026-10-02", "2026-11-02", FRI)).toBe(5);
    expect(paydaysIn("2026-12-25", "2026-12-25", FRI)).toBe(0);
    expect(paydaysIn("2026-12-25", "2026-12-26", FRI)).toBe(1);
  });
  it("finds paydays for every schedule, before and after the known one", () => {
    const two: PaySchedule = { cadence: "fortnightly", anchor: "2026-12-18" };
    expect(paydaysBetween("2026-11-20", "2027-01-15", two)).toEqual(["2026-11-20", "2026-12-04", "2026-12-18", "2027-01-01"]);
    expect(paydayAfter("2026-12-18", two)).toBe("2027-01-01");
    expect(paydaysBetween("2026-10-01", "2027-01-31", { cadence: "four-weekly", anchor: "2026-12-18" })).toEqual(["2026-10-23", "2026-11-20", "2026-12-18", "2027-01-15"]);
    const last: PaySchedule = { cadence: "monthly", anchor: "2026-12-31" };
    expect(paydaysBetween("2026-11-01", "2027-04-01", last)).toEqual(["2026-11-30", "2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(paydayAfter("2027-02-28", last)).toBe("2027-03-31");
    expect(paydayAfter("2027-02-27", last)).toBe("2027-02-28");
    expect(paydayAfter("2026-12-24", { cadence: "irregular", anchor: MONDAY })).toBe("2026-12-28");
  });
});

describe("bills", () => {
  it("sets a €40 bill aside over four paydays as 10, 20, 30, 40", () => {
    expect(["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"].map((d) => heldFor(bill(), d, FRI))).toEqual([1000, 2000, 3000, 4000]);
    expect(heldFor(bill(), "2026-12-03", FRI)).toBe(0);
  });
  it("spreads over five paydays, rounds cents up, and still ends exactly full", () => {
    const b = bill({ cents: 999, firstDue: "2026-11-02" });
    const held = ["2026-10-02", "2026-10-09", "2026-10-16", "2026-10-23", "2026-10-30"].map((d) => heldFor(b, d, FRI));
    expect(held).toEqual([200, 400, 600, 800, 999]);
  });
  it("is fully covered before a due date that falls on payday", () => {
    expect(heldFor(bill({ firstDue: "2026-12-25" }), "2026-12-24", FRI)).toBe(4000);
  });
  it("keeps an overdue bill at its full amount", () => {
    expect(heldFor(bill({ firstDue: "2026-12-20" }), "2026-12-24", FRI)).toBe(4000);
    // A week later the next one has started building up as well.
    expect(heldFor(bill({ firstDue: "2026-12-20" }), "2026-12-25", FRI)).toBe(4000 + 1000);
  });
  it("moves on when paid early, and holds nothing until the next stretch", () => {
    const paid = bill({ lastDue: "2026-12-28" });
    expect(nextDue(paid)).toBe("2027-01-28");
    expect(heldFor(paid, "2026-12-24", FRI)).toBe(0);
    expect(heldFor(paid, "2027-01-01", FRI)).toBe(1000);
  });
  it("returns to the 31st after a short month", () => {
    const b = bill({ firstDue: "2027-01-31" });
    expect(duesBefore(b, "2027-05-01")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(nextDue({ ...b, lastDue: "2027-02-28" })).toBe("2027-03-31");
  });
  it("covers weekly and yearly bills", () => {
    const rent = bill({ cadence: "weekly", firstDue: "2026-12-28", cents: 20000 });
    expect(heldFor(rent, "2026-12-24", FRI)).toBe(0);
    expect(heldFor(rent, "2026-12-25", FRI)).toBe(20000);
    expect(heldFor(bill({ cadence: "yearly", firstDue: "2027-12-26", cents: 5200 }), "2027-01-01", FRI)).toBe(100);
  });
});

describe("other pay schedules", () => {
  it("holds a monthly bill in full from the one payday before it", () => {
    const pay: PaySchedule = { cadence: "monthly", anchor: "2026-11-30" };
    expect(heldFor(bill(), "2026-11-29", pay)).toBe(0);
    expect(heldFor(bill(), "2026-11-30", pay)).toBe(4000);
    // Every weekly bill before the next payday on the 30th, since nothing else comes in.
    expect(heldFor(bill({ cadence: "weekly", firstDue: "2026-12-02", cents: 1000 }), "2026-12-01", pay)).toBe(4000);
  });
  it("splits a bill over two fortnightly paydays", () => {
    const pay: PaySchedule = { cadence: "fortnightly", anchor: "2026-12-04" };
    expect(["2026-12-04", "2026-12-18"].map((d) => heldFor(bill(), d, pay))).toEqual([2000, 4000]);
  });
});

describe("savings", () => {
  const rent = { cents: 38000, day: "2027-01-02", savingsId: "s" }, phone = { cents: 2000, day: "2026-12-30", savingsId: null };
  it("counts savings towards the bills kept there, and no others", () => {
    expect(afterSavings([rent, phone], new Map([["s", 30000]])).map((x) => x.cents)).toEqual([2000, 8000]);
    expect(afterSavings([rent], new Map([["s", 50000]]))[0].cents).toBe(0);
    expect(afterSavings([rent], new Map([["s", -500]]))[0].cents).toBe(38000);
  });
  it("uses the same savings only once, for the earliest first", () => {
    const again = { ...rent, day: "2027-02-02" };
    expect(afterSavings([again, rent], new Map([["s", 50000]])).map((x) => [x.day, x.cents])).toEqual([["2027-01-02", 0], ["2027-02-02", 26000]]);
  });
  it("moving rent money either way leaves what is safe to spend alone", () => {
    const safe = (bank: number, saved: number) => safeToSpend({ balanceCents: bank, cushionCents: 0, debts: [], goalsCents: 0, today: "2026-12-26", nextPayday: "2027-01-01",
      bills: afterSavings([rent], new Map([["s", saved]])).map((x) => ({ name: "Rent", cents: x.cents, due: x.day })) }).safeCents;
    expect([safe(60000, 0), safe(50000, 10000), safe(22000, 38000), safe(60000, 0)]).toEqual([22000, 22000, 22000, 22000]);
    expect(safe(20000, 40000)).toBe(20000); // the €20 beyond the rent is saved, not spendable
  });
});

describe("shared costs", () => {
  it("splits to the cent, and never loses one", () => {
    expect(shareOf(10000, 4)).toEqual({ share: 2500, rest: 7500 });
    expect(shareOf(10001, 3)).toEqual({ share: 3334, rest: 6667 });
    for (let people = 2; people <= 50; people++) { const { share, rest } = shareOf(9999, people); expect(share + rest).toBe(9999); }
  });
});

describe("pace", () => {
  it("matches the weekly card it came from", () => {
    // €72.81 after five of seven days is €101.93 by the end.
    expect(pace({ limitCents: 22500, spentCents: 7281, start: "2026-12-20", end: "2026-12-27", today: "2026-12-24", openedOn: "2026-10-01" })).toMatchObject({ gone: 5, days: 7, endCents: 10193 });
  });
  it("follows a month and a year, counting only recorded days", () => {
    const month = pace({ limitCents: 31000, spentCents: 12000, start: "2026-12-01", end: "2027-01-01", today: "2026-12-10", openedOn: "2026-01-01" });
    expect([month.endCents, month.planOn("2026-12-10")]).toEqual([37200, 10000]);
    expect(pace({ limitCents: 31000, spentCents: 1000, start: "2026-12-01", end: "2027-01-01", today: "2026-12-30", openedOn: "2026-12-21" }).endCents).toBe(1100);
    expect(pace({ limitCents: 120000, spentCents: 36600, start: "2028-01-01", end: "2029-01-01", today: "2028-12-31", openedOn: "2026-01-01" })).toMatchObject({ days: 366, left: 0, endCents: 36600 });
  });
});

describe("safe to spend", () => {
  const base = { cushionCents: 0, bills: [], debts: [], goalsCents: 0, today: "2026-12-19", nextPayday: "2026-12-25" };
  const held = (name: string, cents: number, due = "2026-12-28") => ({ name, cents, due });

  it("matches the plan’s example: €270, or €45 a day", () => {
    const r = safeToSpend({ ...base, balanceCents: 62000, bills: [held("Bills", 18500)], goalsCents: 4000, debts: [held("Card", 2500)], cushionCents: 10000 });
    expect(r).toMatchObject({ safeCents: 27000, days: 6, perDayCents: 4500, missingCents: 0, cause: null });
  });
  it("matches the recording: €589.50", () => {
    const r = safeToSpend({ ...base, balanceCents: 124150, bills: [held("Bills", 22200)], goalsCents: 18000, debts: [held("Debts", 25000)] });
    expect(r.safeCents).toBe(58950);
    expect(Math.floor(r.safeCents / 14 / 100)).toBe(42);
  });
  it("names the first thing that can’t be covered", () => {
    const r = safeToSpend({ ...base, balanceCents: 10000, bills: [held("Rent", 9000, "2026-12-30"), held("Phone", 2000, "2026-12-21")], cushionCents: 500 });
    expect(r).toMatchObject({ safeCents: 0, perDayCents: 0, missingCents: 1500, cause: "Rent" });
    expect(safeToSpend({ ...base, balanceCents: 10000, cushionCents: 20000 }).cause).toBe("your cushion");
    expect(safeToSpend({ ...base, balanceCents: -100 }).cause).toBe("your balance");
  });
  it("counts seven days on payday itself", () => {
    expect(safeToSpend({ ...base, balanceCents: 7000, today: "2026-12-25", nextPayday: paydayAfter("2026-12-25", FRI) })).toMatchObject({ days: 7, perDayCents: 1000, nextPayday: "2027-01-01" });
  });
});

describe("looking ahead", () => {
  it("draws overdue bills tomorrow and pay on payday", () => {
    const points = forecast(10000, "2026-12-23", "2026-12-26", [{ day: "2026-12-20", cents: -4000 }, { day: "2026-12-25", cents: 45000 }]);
    expect(points.map((p) => p.cents)).toEqual([10000, 6000, 51000, 51000]);
  });
  it("works past balances back from today", () => {
    expect(history(5000, "2026-12-21", "2026-12-23", [{ day: "2026-12-23", cents: -500 }, { day: "2026-12-22", cents: 2000 }]).map((p) => p.cents)).toEqual([3500, 5500, 5000]);
  });
  it("asks goals only for what is left this week", () => {
    const g = { id: "g", name: "Trip", targetCents: 90000, weeklyCents: 4000, savedCents: 54000, savedThisWeekCents: 0 };
    expect(goalStillToFund(g)).toBe(4000);
    expect(goalStillToFund({ ...g, savedThisWeekCents: 1500 })).toBe(2500);
    expect(goalStillToFund({ ...g, savedThisWeekCents: -5000 })).toBe(4000);
    expect(goalStillToFund({ ...g, savedCents: 89000 })).toBe(1000);
    expect(goalStillToFund({ ...g, savedCents: 95000 })).toBe(0);
    expect(goalStillToFund({ ...g, savedThisWeekCents: 1500 }, 4)).toBe(2500 + 12000); // paid monthly: three more weeks to cover
    expect(paydaysToGoal(36000, 4000)).toBe(9);
    expect(paydaysToGoal(36000, 0)).toBeNull();
  });
  it("estimates when a debt is gone", () => {
    expect(payOff(24000, 4000, 0, "monthly")).toMatchObject({ payments: 6, interestCents: 0 });
    // €1,000 at 12% a year, €100 a month: ten full payments and a small eleventh.
    const loan = payOff(100000, 10000, 12, "monthly")!;
    expect(loan.payments).toBe(11);
    expect(loan.interestCents).toBeGreaterThan(5800);
    expect(loan.interestCents).toBeLessThan(6000);
    expect(payOff(100000, 1000, 12, "monthly")).toBeNull();
    expect(payOff(100000, 0, 0, "weekly")).toBeNull();
  });
});

describe("typing", () => {
  it("reads amounts", () => {
    const cases: [string, number | null][] = [["4.50", 450], ["4,5", 450], ["€1,200", 120000], ["1.200,50", 120050], ["1,200.50", 120050], ["12", 1200], ["", null], ["-4", null], ["1.2.3", null], ["abc", null], ["999999999", null], ["2,34,56,789.50", 2345678950], ["1,20,000", 12000000], ["1,20", 120], ["1,2,3", null]];
    for (const [text, cents] of cases) expect(parseAmount(text), text).toBe(cents);
  });
  it("splits a name from an amount", () => {
    expect(parseQuickAdd("coffee 4.50")).toEqual({ label: "Coffee", cents: 450 });
    expect(parseQuickAdd("€4,50 coffee")).toEqual({ label: "Coffee", cents: 450 });
    expect(parseQuickAdd("7up 2.20")).toEqual({ label: "7up", cents: 220 });
    expect(parseQuickAdd("2 coffees 9")).toEqual({ label: "2 coffees", cents: 900 });
    expect(parseQuickAdd("cinema €12 row 5")).toEqual({ label: "Cinema row 5", cents: 1200 });
    expect(parseQuickAdd("Café Nero 3.80€")).toEqual({ label: "Café Nero", cents: 380 });
    for (const bad of ["coffee", "4.50", "", "coffee 0"]) expect(parseQuickAdd(bad), bad).toBeNull();
  });
  it("reads every currency sign, and a balance below zero", () => {
    expect(parseQuickAdd("coffee £4.50")).toEqual({ label: "Coffee", cents: 450 });
    expect(parseQuickAdd("$12 cinema row 5")).toEqual({ label: "Cinema row 5", cents: 1200 });
    expect(parseQuickAdd("chai ₹1,20,000")).toEqual({ label: "Chai", cents: 12000000 });
    expect(["-20", "−£20.50", "£-20", "£1,000", "0", "lots", "--5"].map(parseBalance)).toEqual([-2000, -2050, -2000, 100000, 0, null, null]);
  });
  it("writes each person’s currency, without one affecting another", () => {
    const pounds = moneyIn("GBP"), rupees = moneyIn("INR");
    expect([pounds.money(450), rupees.money(12345600), pounds.moneyRound(-150), moneyIn("USD").money(100000)]).toEqual(["£4.50", "₹1,23,456", "−£2", "$1,000"]);
    for (const code of currencyCodes) for (const c of moneyIn(code).money(-123456789)) expect(() => DotNumber({ value: c }), c).not.toThrow();
  });
  it("names both ends of a transfer", () => {
    expect(transferOf({ delta_cents: -300, savings_id: "a", to_savings_id: null })).toEqual({ from: null, to: "a" });
    expect(transferOf({ delta_cents: 300, savings_id: "a", to_savings_id: null })).toEqual({ from: "a", to: null });
    expect(transferOf({ delta_cents: 300, savings_id: "a", to_savings_id: "b" })).toEqual({ from: "a", to: "b" });
  });
  it("writes euros", () => {
    const { money: euro, moneyRound: euroRound } = moneyIn("EUR");
    expect([euro(4500), euro(450), euro(-124150), euroRound(58950), euroRound(-150)]).toEqual(["€45", "€4.50", "−€1,241.50", "€589", "−€2"]);
  });
  it("writes a spreadsheet file that can’t run formulas", () => {
    const row = { id: "1", kind: "spending" as const, delta_cents: -450, label: '=HYPERLINK("x")', category_id: "f", occurred_on: "2026-12-24", bill_id: null, goal_id: null, debt_id: null, due_on: null, payday_on: null, savings_id: null, to_savings_id: null, bank_cents: -450, shared_id: null, total_cents: 1800, people: 4, receipt_path: null, parts: null, items: null, dismissed: [] };
    const account = (id: string | null) => id ?? "Main account";
    const [head, first, second] = toCsv([row, { ...row, kind: "savings", label: "x", category_id: null, delta_cents: 30000, savings_id: "Backup", to_savings_id: "Trips", bank_cents: 0, total_cents: null, people: null }], () => "Food", account, "GBP").split("\r\n");
    expect(head).toContain("Amount in GBP,From account,To account");
    expect(first).toContain(`"'=HYPERLINK(""x"")",spending,"Food",-4.50,"Main account",,18.00,4`);
    expect(second).toContain(`300.00,"Backup","Trips"`);
    expect(toCsv([{ ...row, label: "Shop", category_id: null, parts: [{ category_id: "f", cents: 300 }, { category_id: null, cents: 150 }] }], (id) => (id ? "Food" : ""), account, "GBP")).toContain(`"Food 3.00, No budget 1.50"`);
  });
});

describe("splits and one-off bills", () => {
  it("scales a split to a share without losing a cent", () => {
    for (const to of [1, 7, 333, 5199]) expect(scaleParts([{ category_id: "a", cents: 4000 }, { category_id: "b", cents: 1200 }, { category_id: null, cents: 1 }], to).reduce((n, p) => n + p.cents, 0)).toBe(to);
  });
  it("expects a bill that comes once only once", () => {
    const once = bill({ cadence: "once" });
    expect([nextDue(once), duesBefore(once, "2027-12-31")]).toEqual(["2026-12-28", ["2026-12-28"]]);
    const settled = bill({ cadence: "once", lastDue: "2026-12-28" });
    expect(duesBefore(settled, "2027-12-31")).toEqual([]);
    expect(heldFor(settled, "2027-01-02", FRI)).toBe(0);
  });
});

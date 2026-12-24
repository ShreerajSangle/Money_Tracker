import { describe, expect, it } from "vitest";
import { addDays, addMonths, daysBetween, paydaysIn, todayIn, weekday, weekStart } from "@/lib/money/dates";
import { toCsv } from "@/lib/money/csv";
import { euro, euroRound } from "@/lib/money/format";
import { parseAmount, parseQuickAdd } from "@/lib/money/parse";
import { duesBefore, forecast, goalStillToFund, heldFor, history, nextDue, payOff, paydaysToGoal, safeToSpend, type Repeating } from "@/lib/money/plan";

const FRI = 5;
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
    expect(weekStart("2026-12-24", FRI)).toBe("2026-12-18");
    expect(weekStart("2026-12-25", FRI)).toBe("2026-12-25");
    expect(paydaysIn("2026-11-28", "2026-12-28", FRI)).toBe(4);
    expect(paydaysIn("2026-10-02", "2026-11-02", FRI)).toBe(5);
    expect(paydaysIn("2026-12-25", "2026-12-25", FRI)).toBe(0);
    expect(paydaysIn("2026-12-25", "2026-12-26", FRI)).toBe(1);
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

describe("safe to spend", () => {
  const base = { cushionCents: 0, bills: [], debts: [], goalsCents: 0, today: "2026-12-19", payday: FRI };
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
    expect(safeToSpend({ ...base, balanceCents: 7000, today: "2026-12-25" })).toMatchObject({ days: 7, perDayCents: 1000, nextPayday: "2027-01-01" });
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
    const cases: [string, number | null][] = [["4.50", 450], ["4,5", 450], ["€1,200", 120000], ["1.200,50", 120050], ["1,200.50", 120050], ["12", 1200], ["", null], ["-4", null], ["1.2.3", null], ["abc", null], ["99999999", null]];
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
  it("writes euros", () => {
    expect([euro(4500), euro(450), euro(-124150), euroRound(58950), euroRound(-150)]).toEqual(["€45", "€4.50", "−€1,241.50", "€589", "−€2"]);
  });
  it("writes a spreadsheet file that can’t run formulas", () => {
    const row = { id: "1", kind: "spending" as const, delta_cents: -450, label: '=HYPERLINK("x")', category_id: "f", occurred_on: "2026-12-24", bill_id: null, goal_id: null, debt_id: null, due_on: null, payday_on: null };
    expect(toCsv([row], () => "Food").split("\r\n")[1]).toBe(`2026-12-24,"'=HYPERLINK(""x"")",spending,"Food",-4.50`);
  });
});

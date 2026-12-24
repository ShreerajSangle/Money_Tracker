import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/money/dates";
import { moneyIn } from "@/lib/money/format";
import { byWeekday, fullWeeks, nextToUsual, places, smallOnes, subscriptionCost, weekSentence, type Spend } from "@/lib/money/habits";

const FRI = 5, today = "2026-12-22"; // a Tuesday, so the week began on Friday 18 December
const starts = ["2026-11-20", "2026-11-27", "2026-12-04", "2026-12-11"];
const spend = (day: string, cents: number, label = "Shop", categoryId: string | null = "food"): Spend => ({ day, cents, label, categoryId });
const euro = moneyIn("EUR").money;
const name = (id: string | null) => ({ food: "Food", fun: "Fun" })[id ?? ""] ?? "other things";

// Every usual week: €20 of food on Saturday, €10 of fun on Sunday, €50 of food on Thursday.
const usualWeeks = starts.flatMap((w) => [spend(addDays(w, 1), 2000), spend(addDays(w, 2), 1000, "Cinema", "fun"), spend(addDays(w, 6), 5000)]);

describe("habits", () => {
  it("counts only weeks recorded from start to finish", () => {
    expect(fullWeeks("2026-11-20", today, FRI)).toEqual(starts);
    expect(fullWeeks("2026-11-21", today, FRI)).toEqual(starts.slice(1));
    expect(fullWeeks("2025-01-01", today, FRI)).toHaveLength(8);
  });

  it("says nothing about usual until there are four full weeks", () => {
    const three = starts.slice(1);
    expect(nextToUsual(usualWeeks, three, today, FRI)).toBeNull();
    expect(weekSentence(null, name, euro)).toBeNull();
    expect(byWeekday(usualWeeks, three)).toBeNull();
  });

  it("compares this week with the same days of a usual week, and finds the day", () => {
    const usual = nextToUsual([...usualWeeks, spend("2026-12-18", 1800), spend("2026-12-19", 2000), spend("2026-12-20", 1000, "Cinema", "fun")], starts, today, FRI)!;
    expect(usual).toMatchObject({ nowCents: 4800, usualCents: 3000 }); // Thursday's €50 hasn't come round yet
    expect(usual.categories[0]).toMatchObject({ id: "food", gapCents: 1800, topDay: "2026-12-18" });
    expect(weekSentence(usual, name, euro)).toBe("You spent €18 more than usual on Food, mostly on Friday.");
  });

  it("notices spending less, and an ordinary week", () => {
    expect(weekSentence(nextToUsual([...usualWeeks, spend("2026-12-20", 1000, "Cinema", "fun")], starts, today, FRI), name, euro)).toBe("You spent €20 less than usual on Food so far this week.");
    expect(weekSentence(nextToUsual([...usualWeeks, spend("2026-12-19", 2100), spend("2026-12-20", 1000, "Cinema", "fun")], starts, today, FRI), name, euro)).toBe("This week looks like a usual one so far.");
  });

  it("averages each weekday", () => {
    const days = byWeekday(usualWeeks, starts)!;
    expect(days.map((d) => d.cents)).toEqual([0, 0, 0, 5000, 0, 2000, 1000]);
  });

  it("groups places whatever the capitals, and leaves out one-offs", () => {
    expect(places([spend(today, 300, "Coffee"), spend(today, 450, "coffee "), spend(today, 9000, "Coat")])).toEqual([{ label: "Coffee", count: 2, cents: 750 }]);
  });

  it("adds up small purchases and subscriptions", () => {
    expect(smallOnes([spend(today, 300, "Coffee"), spend(today, 1000, "Coffee"), spend(today, 1001)])).toMatchObject({ count: 2, cents: 1300, top: { label: "Coffee" } });
    expect(subscriptionCost([{ cents: 1100, cadence: "monthly" }, { cents: 6000, cadence: "yearly" }, { cents: 100, cadence: "weekly" }])).toEqual({ yearCents: 24400, monthCents: 2033 });
  });
});

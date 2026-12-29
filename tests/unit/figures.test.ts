import { describe, expect, it } from "vitest";
import { arcs, countdown, counting, keptWord, marksOf, startOf, tightest } from "@/lib/money/figures";

describe("the hundred marks", () => {
  const total = (list: { marks: number }[]) => list.reduce((n, p) => n + p.marks, 0);
  it("always add up to the share they stand for", () => {
    const thirds = marksOf([{ name: "a", cents: 100 }, { name: "b", cents: 100 }, { name: "c", cents: 100 }], 300);
    expect(total(thirds)).toBe(100);
    expect(thirds.map((p) => p.marks)).toEqual([34, 33, 33]);
    expect(total(marksOf([{ name: "a", cents: 430 }], 1000))).toBe(43);
  });
  it("show something small as one mark, never none", () => {
    expect(marksOf([{ name: "a", cents: 1 }, { name: "b", cents: 9000 }], 10000).map((p) => p.marks)).toEqual([1, 89]);
  });
  it("never pass a hundred, even when more is asked for than came in", () => {
    const over = marksOf([{ name: "a", cents: 900 }, { name: "b", cents: 600 }], 1000);
    expect(total(over)).toBe(100);
    expect(over[0].marks).toBeGreaterThan(over[1].marks);
  });
  it("are empty without a whole, and skip what is zero or less", () => {
    expect(total(marksOf([{ name: "a", cents: 5 }], 0))).toBe(0);
    expect(marksOf([{ name: "a", cents: 0 }, { name: "b", cents: -5 }], 100).map((p) => p.marks)).toEqual([0, 0]);
  });
});

describe("rings", () => {
  it("start where the last part ended and stay within one turn", () => {
    const parts = arcs([500, 300, 200], 1000);
    expect(parts.map((p) => Math.round(p.from))).toEqual([0, 50, 80]);
    expect(parts.reduce((n, p) => n + p.size, 0)).toBeCloseTo(100);
  });
  it("leave the rest of the turn open, and squeeze in when parts pass the whole", () => {
    expect(arcs([250], 1000)[0].size).toBe(25);
    expect(arcs([900, 900], 1000).reduce((n, p) => n + p.size, 0)).toBeCloseTo(100);
    expect(arcs([0, -4], 0).map((p) => p.size)).toEqual([0, 0]);
  });
});

describe("counting down", () => {
  it("finds midnight where the person is, in summer, in winter and on the days clocks change", () => {
    expect(new Date(startOf("2026-07-01", "Europe/Dublin")).toISOString()).toBe("2026-06-30T23:00:00.000Z");
    expect(new Date(startOf("2026-12-29", "Europe/Dublin")).toISOString()).toBe("2026-12-29T00:00:00.000Z");
    expect(new Date(startOf("2026-10-26", "Europe/Dublin")).toISOString()).toBe("2026-10-26T00:00:00.000Z");
    expect(new Date(startOf("2026-03-30", "Europe/Dublin")).toISOString()).toBe("2026-03-29T23:00:00.000Z");
    expect(new Date(startOf("2026-12-29", "Asia/Kolkata")).toISOString()).toBe("2026-12-28T18:30:00.000Z");
    expect(new Date(startOf("2026-12-29", "America/New_York")).toISOString()).toBe("2026-12-29T05:00:00.000Z");
  });
  it("writes days, hours, minutes and seconds, and stops at nothing", () => {
    const s = 1000, m = 60 * s, h = 60 * m, d = 24 * h;
    expect(countdown(13 * d + 5 * h + 51 * m + 7 * s)).toBe("13d 05h 51m 07s");
    expect(countdown(2 * h + 3 * s)).toBe("02h 00m 03s");
    expect(countdown(0)).toBe("00h 00m 00s");
    expect(countdown(-5000)).toBe("00h 00m 00s");
  });
});

describe("words for figures", () => {
  it("says how a month went", () => {
    expect([30, 20, 19, 10, 9, 1, 0, -4].map(keptWord)).toEqual(["Strong", "Strong", "Good", "Good", "A little", "A little", "Nothing kept", "Overspent"]);
  });
  it("finds the budget closest to its limit, leaving out those without one", () => {
    const b = (name: string, spentCents: number, limitCents: number) => ({ name, spentCents, limitCents });
    expect(tightest([b("Food", 50, 100), b("Gifts", 80, 100), b("None", 900, 0)])?.name).toBe("Gifts");
    expect(tightest([b("None", 900, 0)])).toBeNull();
  });
});

describe("numbers that count", () => {
  it("run from the old amount to the new one, and end exactly on it", () => {
    expect(counting("€100", "€200", 0.5)).toBe("€150");
    expect(counting("€1,000", "€2,000", 0.25)).toBe("€1,250");
    expect(counting("€1.50", "€3.50", 0.5)).toBe("€2.50");
    expect(counting("€100", "−€100", 0.75)).toBe("−€50");
    expect(counting("€100", "€217.43", 1)).toBe("€217.43");
  });
  it("group rupees the way they are written", () => {
    expect(counting("₹0", "₹2,00,000", 0.75)).toBe("₹1,50,000");
  });
  it("don't count between things that aren't the same kind of number", () => {
    expect(counting("€100", "£200", 0.5)).toBe("£200");
    expect(counting("3/9", "4/9", 0.5)).toBe("4/9");
    expect(counting("", "€5", 0.5)).toBe("€5");
  });
});

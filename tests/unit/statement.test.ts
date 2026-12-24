import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readStatement } from "@/lib/smart/statement";
import { amountsIn, hideNumbers, readDay, signedAmount } from "@/lib/smart/text";

const today = "2026-12-24";
const head = "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance";
const rows = [
  "CARD_PAYMENT,Current,2026-12-20 10:22:11,2026-12-21 08:00:00,TESCO STORES 4123,-52.40,0.00,EUR,COMPLETED,947.60",
  "TOPUP,Current,2026-12-18 09:00:00,2026-12-18 09:00:01,ACME LTD SALARY,450.00,0.00,EUR,COMPLETED,1000.00",
  'EXCHANGE,Current,2026-12-17 09:00:00,2026-12-17 09:00:01,"Say ""hi"", Bob",-10.00,0.50,EUR,COMPLETED,550.00',
  "CARD_PAYMENT,Current,2026-12-22 10:00:00,,Hotel,-90.00,0.00,EUR,PENDING,",
  "CARD_PAYMENT,Current,2026-12-16 10:00:00,2026-12-16 10:00:00,Shop,-9.00,0.00,EUR,REVERTED,",
  "TRANSFER,Savings,2026-12-15 10:00:00,2026-12-15 10:00:00,To Holiday pot,100.00,0.00,EUR,COMPLETED,100.00",
];
const bytes = (text: string) => new TextEncoder().encode(text);
const parse = (text: string) => { const s = readStatement(bytes(text), today); if (!s || s === "too big") throw new Error("not read"); return s; };

/** The same rows as a real Excel file: shared words, numbers, and dates as Excel counts them. */
function workbook(lines: string[]) {
  const words: string[] = [], word = (t: string) => { let i = words.indexOf(t); if (i < 0) i = words.push(t) - 1; return i; };
  const table = lines.map((l) => l.match(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)!.slice(0, 10).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')));
  const cell = (v: string, r: number, c: number) => {
    const at = `${String.fromCharCode(65 + c)}${r + 1}`;
    if (!v) return `<c r="${at}"/>`;
    if (/^\d{4}-/.test(v)) return `<c r="${at}" s="2"><v>${Date.parse(`${v.replace(" ", "T")}Z`) / 86_400_000 + 25569}</v></c>`;
    return /^-?[\d.]+$/.test(v) ? `<c r="${at}"><v>${v}</v></c>` : `<c r="${at}" t="s"><v>${word(v)}</v></c>`;
  };
  const sheet = `<worksheet><sheetData>${table.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i, c)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const safe = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  return zipSync({
    "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Statement" sheetId="1" r:id="rId3"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId3" Type="x" Target="worksheets/sheet7.xml"/></Relationships>'),
    "xl/sharedStrings.xml": strToU8(`<sst>${words.map((t) => `<si><t>${safe(t)}</t></si>`).join("")}</sst>`),
    "xl/worksheets/sheet7.xml": strToU8(sheet),
  });
}

describe("bank statements", () => {
  it("reads a Revolut file: amounts, fees, directions, and what to leave out", () => {
    const s = parse([head, ...rows].join("\n"));
    expect(s.rows.map((r) => [r.seen.day, r.seen.label, r.seen.cents, r.seen.out, r.seen.currency])).toEqual([
      ["2026-12-20", "TESCO STORES 4123", 5240, true, "EUR"], ["2026-12-18", "ACME LTD SALARY", 45000, false, "EUR"], ["2026-12-17", 'Say "hi", Bob', 1050, true, "EUR"],
    ]);
    expect([s.notFinished, s.otherAccounts]).toEqual([2, 1]);
  });
  it("reads the same from Excel, and knows they are the same rows", () => {
    const excel = readStatement(workbook([head, ...rows]), today), csv = parse([head, ...rows].join("\r\n"));
    expect(excel).toEqual(csv);
  });
  it("knows a row again in an overlapping file, and keeps two identical payments apart", () => {
    const fare = "2026-12-19,Bus fare,-2.00";
    const a = parse(["Date,Description,Amount", fare, fare, "2026-12-18,Lunch,-9.00"].join("\n")).rows, b = parse(["Date,Description,Amount", "2026-12-21,Cinema,-12", fare, fare].join("\n")).rows;
    expect(new Set(a.map((r) => r.ref)).size).toBe(3);
    expect(b.slice(1).map((r) => r.ref)).toEqual(a.slice(0, 2).map((r) => r.ref));
  });
  it("uses the bank’s own IDs when there are any", () => {
    expect(parse("Transaction ID,Date,Description,Amount\nTX-9,2026-12-19,Lunch,-9").rows[0].ref).toBe("id:TX-9");
  });
  it("reads other banks: separate columns for in and out, semicolons and decimal commas", () => {
    const s = parse("Statement for you\nDate;Details;Debit;Credit\n23/12/2026;Lidl;1.234,50;\n22/12/2026;Refund Zara;;20,00\n");
    expect(s.rows.map((r) => [r.seen.day, r.seen.cents, r.seen.out, r.seen.doubts])).toEqual([["2026-12-23", 123450, true, []], ["2026-12-22", 2000, false, []]]);
  });
  it("doesn’t guess a direction or a date it can’t tell", () => {
    const [row] = parse("Date,Description,Amount\n05/06/2026,Lunch,9.00").rows;
    expect(row.seen).toMatchObject({ out: null, cents: 900, day: "2026-06-05", doubts: ["day"] });
    // Running in order settles which way round they are.
    expect(parse("Date,Description,Amount\n11/01/2026,a,-1\n11/02/2026,b,-1\n12/01/2026,c,-1").rows.map((r) => [r.seen.day, r.seen.doubts.length])).toEqual([["2026-11-01", 0], ["2026-11-02", 0], ["2026-12-01", 0]]);
  });
  it("refuses files that aren’t statements, are broken, or unpack to something huge", () => {
    for (const file of [bytes("hello"), bytes("name,colour\nbob,red"), new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]), new Uint8Array([0xff, 0xfe, 0x00])]) expect(readStatement(file, today)).toBeNull();
    expect(readStatement(zipSync({ "xl/worksheets/sheet1.xml": new Uint8Array(41 * 1024 * 1024) }), today)).toBeNull();
    expect(readStatement(bytes(["Date,Description,Amount", ...Array(5001).fill("2026-12-01,x,-1")].join("\n")), today)).toBe("too big");
  });
});

describe("reading text", () => {
  it("reads amounts with either sign", () => {
    expect(["-4.50", "€12", "(3.00)", "1.234,50-", "−£7", "+20.00", "EUR 9.99", "12 May", ""].map(signedAmount)).toEqual([-450, 1200, -300, -123450, -700, 2000, 999, null, null]);
  });
  it("reads dates however they are written, and says when it isn’t sure", () => {
    const day = (t: string) => { const r = readDay(t, today); return r && [r.day, r.sure]; };
    expect(day("23/12/2026 14:02")).toEqual(["2026-12-23", true]);
    expect(day("05/06/26")).toEqual(["2026-06-05", false]);
    expect(day("23 Dec 2026")).toEqual(["2026-12-23", true]);
    expect(day("Dec 3, 2026")).toEqual(["2026-12-03", true]);
    expect(day("Tue 22nd December, 10:15")).toEqual(["2026-12-22", true]);
    expect(day("2 Jan")).toEqual(["2027-01-02", true]);
    expect(day("4 July")).toEqual(["2026-07-04", false]);
    expect(day("31/02/2026")).toBeNull();
    expect(day("total 12.50")).toBeNull();
  });
  it("hides card and account numbers but keeps amounts and dates", () => {
    const text = "Paid 1,234.50 on 2026-12-23 14:02 card 4319 1234 5678 9012 IBAN IE29 AIBK 9311 5212 3456 78 ref 12345";
    expect(hideNumbers(text)).toBe("Paid 1,234.50 on 2026-12-23 14:02 card [hidden] IBAN [hidden] ref 12345");
    expect(amountsIn(text).has(123450)).toBe(true);
  });
});

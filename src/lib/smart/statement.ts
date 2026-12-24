import { createHash } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import type { Day } from "@/lib/money/dates";
import type { Seen } from "./entry";
import { dateOrder, readDay, signedAmount } from "./text";

/** Bank statements are read here, by the app. Nothing in them goes to the photo or text models. */
export type StatementRow = { ref: string; seen: Seen };
export type Statement = { rows: StatementRow[]; notFinished: number; otherAccounts: number };
const MAX_ROWS = 5000, MAX_UNZIPPED = 40 * 1024 * 1024;
type Cell = string | number;

export const isSheet = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (xml: string) => xml.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e: string) => (e[0] !== "#" ? entities[e] ?? all : String.fromCodePoint(Math.min(0x10ffff, e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) || 32)));
const textIn = (xml: string) => plain([...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(""));

/** The first sheet of an Excel file, as rows of cells. */
export function sheetCells(bytes: Uint8Array): Cell[][] {
  let size = 0;
  const files = unzipSync(bytes, { filter: (f) => {
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name)) return false;
    size += f.originalSize;
    if (size > MAX_UNZIPPED) throw new Error("too big");
    return true;
  } });
  const read = (name: string) => (files[name] ? strFromU8(files[name]) : "");
  const first = read("xl/workbook.xml").match(/<(?:\w+:)?sheet\s[^>]*r:id="([^"]+)"/)?.[1];
  const target = first && read("xl/_rels/workbook.xml.rels").match(new RegExp(`<Relationship\\s[^>]*Id="${first.replace(/\W/g, "")}"[^>]*>`))?.[0].match(/Target="([^"]+)"/)?.[1];
  const sheet = (target && read(target.startsWith("/") ? target.slice(1) : `xl/${target}`)) || read("xl/worksheets/sheet1.xml");
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => textIn(m[1]));
  return [...sheet.matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)].map(([, row]) => {
    const cells: Cell[] = [];
    for (const [, attributes, inside = ""] of row.matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const letters = attributes?.match(/\br="([A-Z]{1,3})\d+"/)?.[1], type = attributes?.match(/\bt="(\w+)"/)?.[1];
      const at = letters ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length;
      const value = inside.match(/<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</)?.[1];
      if (at > 200) continue;
      cells[at] = type === "s" ? shared[Number(value)] ?? "" : type === "inlineStr" ? textIn(inside) : value === undefined ? "" : type === "str" || type === "e" || type === "b" || !Number.isFinite(Number(value)) ? plain(value) : Number(value);
    }
    return Array.from(cells, (c) => c ?? "");
  });
}

/** Comma, semicolon or tab, whichever the first lines use. Quoted cells may hold any of them, and new lines. */
export function csvCells(text: string): Cell[][] {
  const t = text.replace(/^\uFEFF/, ""), top = t.slice(0, 2000), mark = [",", ";", "\t"].sort((a, b) => top.split(b).length - top.split(a).length)[0];
  const rows: Cell[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === mark || c === "\n") { rows.at(-1)!.push(cell.trim()); cell = ""; if (c === "\n") rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell.trim());
  return rows.filter((r) => r.some((c) => c !== ""));
}

/** What banks call their columns. The first match wins, so the better one is listed first. */
const columns = {
  day: [/^started date/i, /^(posted )?transactions? date/i, /^date/i, /^completed date/i, /date$/i, /^(booking|value|posting)/i],
  label: [/^description/i, /^(transaction )?(details|narrative)/i, /^(merchant|payee|counterparty|name)/i, /^(reference|memo|particulars)/i, /description/i],
  amount: [/^amount/i, /^(transaction |net )?amount/i, /^value$/i],
  out: [/^(paid|money) out/i, /^debit/i, /withdrawal/i, /debit amount/i], in: [/^(paid|money) in/i, /^credit/i, /deposit/i, /credit amount/i],
  currency: [/currency/i], state: [/^(state|status)$/i], type: [/^(transaction )?type$/i], product: [/^product$/i], fee: [/^fee/i], balance: [/^(running )?balance/i], id: [/^(transaction|payment) id$/i, /^id$/i],
} as const;
type Columns = Partial<Record<keyof typeof columns, number>>;

function findColumns(head: Cell[]): Columns | null {
  const names = head.map((c) => String(c).trim()), found: Columns = {};
  for (const [key, patterns] of Object.entries(columns) as [keyof typeof columns, readonly RegExp[]][]) for (const p of patterns) { const i = names.findIndex((n) => p.test(n)); if (i >= 0) { found[key] = i; break; } }
  return found.day !== undefined && found.label !== undefined && (found.amount !== undefined || found.out !== undefined || found.in !== undefined) ? found : null;
}

/** Excel counts days from the end of 1899. */
const excelTime = (n: number) => new Date(Math.round((n - 25569) * 86400) * 1000).toISOString().slice(0, 19).replace("T", " ");

/** Null when the file isn't a statement this can read. */
export function readStatement(bytes: Uint8Array, today: Day): Statement | "too big" | null {
  let cells: Cell[][];
  try { cells = isSheet(bytes) ? sheetCells(bytes) : csvCells(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return null; }
  const top = cells.slice(0, 20).findIndex((r) => findColumns(r));
  if (top < 0) return null;
  const at = findColumns(cells[top])!, body = cells.slice(top + 1).filter((r) => r.some((c) => c !== ""));
  if (body.length > MAX_ROWS) return "too big";
  const text = (r: Cell[], key: keyof Columns) => (at[key] === undefined ? "" : String(r[at[key]!] ?? "").trim());
  const when = (r: Cell[]) => { const c = r[at.day!]; return typeof c === "number" && c > 20000 && c < 80000 ? excelTime(c) : String(c ?? "").trim(); };
  const money = (r: Cell[], key: keyof Columns) => { const c = at[key] === undefined ? "" : r[at[key]!]; return typeof c === "number" ? Math.round(c * 100) : signedAmount(String(c ?? "")); };
  const order = dateOrder(body.map(when)), seenBefore = new Map<string, number>();
  const result: Statement = { rows: [], notFinished: 0, otherAccounts: 0 };
  // Some banks show every amount as positive and say which way it went in another column.
  const signed = at.amount === undefined || body.some((r) => (money(r, "amount") ?? 0) < 0);

  for (const r of body) {
    const label = text(r, "label").replace(/\s+/g, " ").slice(0, 120), state = text(r, "state"), product = text(r, "product"), type = text(r, "type");
    if (state && !/^(completed?|booked|posted|settled|cleared)$/i.test(state)) { result.notFinished++; continue; }
    if (product && !/^(current|main|checking|card)/i.test(product)) { result.otherAccounts++; continue; }
    let cents = at.amount !== undefined ? money(r, "amount") : null, out: boolean | null = cents === null || !signed ? null : cents < 0;
    if (at.amount === undefined) { const paid = money(r, "out"), got = money(r, "in"); if (paid) { cents = -Math.abs(paid); out = true; } else if (got) { cents = Math.abs(got); out = false; } }
    else if (!signed) out = /debit|\bdr\b/i.test(type) ? true : /credit|\bcr\b/i.test(type) ? false : null;
    // The fee leaves the account too, on top of the amount.
    const fee = Math.abs(money(r, "fee") ?? 0);
    if (cents !== null && fee) cents = (signed ? cents : out ? -Math.abs(cents) : cents) - fee;
    const read = readDay(when(r), today, order);
    if (cents === 0 || (!label && cents === null) || (!read && cents === null)) continue; // headings, totals and blank lines
    const id = text(r, "id"), print = [when(r), cents, label, money(r, "balance")].join("|"), again = seenBefore.get(print) ?? 0;
    seenBefore.set(print, again + 1);
    const code = text(r, "currency").toUpperCase();
    result.rows.push({
      ref: id ? `id:${id.slice(0, 180)}` : `row:${createHash("sha256").update(`${print}|${again}`).digest("hex")}`,
      seen: {
        label: label || "No description", day: read?.day ?? null, out, cents: cents === null ? null : Math.abs(cents), items: [],
        currency: /^[A-Z]{3}$/.test(code) ? code : at.currency === undefined ? "" : null, ...(type && { hint: type.slice(0, 40) }), doubts: read && !read.sure ? ["day"] : [],
      },
    });
  }
  return result;
}

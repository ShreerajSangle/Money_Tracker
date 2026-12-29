// Reads the code itself, so a new page, action or key that breaks a safety rule fails here before it is pushed.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "../..");
// Files not yet committed count too, but never the ignored ones, which is where real keys belong.
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
const text = (file: string) => { try { return readFileSync(join(root, file), "utf8"); } catch { return ""; } }; // deleted, not yet committed
const code = files.filter((f) => f.startsWith("src/") && /\.tsx?$/.test(f));
const checks = /\b(requireMember|requireOwner|requireJoining|loadMoney)\(/;

/** Each function a "use server" file exports. Anyone on the internet can call these. */
const actionsIn = (source: string) => source.split(/^export (?=async function|const)/m).slice(1).filter((part) => !/^const \w+ = (?!async)/.test(part))
  .map((part) => ({ name: part.match(/^(?:async function|const) (\w+)/)![1], body: part.split(/\n\};?\n/)[0] })); // a helper further down can't vouch for it

describe("every way in", () => {
  // Open on purpose: getting in, leaving, and how the page looks.
  const open = ["signIn", "openInvite", "signOut", "toggleTheme", "toggleMotion"];
  // Check the session step by step themselves, because they run before or while a code is entered.
  const own = ["verifyCode", "startAuthenticator", "confirmAuthenticator"];
  const actions = code.filter((f) => /^["']use server["']/.test(text(f))).flatMap((f) => actionsIn(text(f)).map((a) => ({ ...a, file: f })));

  it("checks who is asking, in every action", () => {
    expect(actions.length).toBeGreaterThan(30);
    expect(actions.filter((a) => !open.includes(a.name) && !(own.includes(a.name) ? /getAccess\(/ : checks).test(a.body)).map((a) => `${a.file}: ${a.name}`)).toEqual([]);
  });
  it("lets only the owner use the admin actions and page", () => {
    const admin = actions.filter((a) => a.file.endsWith("/admin.ts"));
    expect(admin.length).toBe(3);
    expect(admin.filter((a) => !/^[^\n]*\n\s*(const .* = )?await requireOwner\(\)/.test(a.body)).map((a) => a.name)).toEqual([]);
    expect(text("src/app/(app)/admin/page.tsx")).toContain("await requireOwner()");
  });
  it("checks who is asking, on every private page and download", () => {
    const doors = code.filter((f) => /\/(page|route)\.tsx?$/.test(f) && !f.startsWith("src/app/(public)/"));
    const early = doors.filter((f) => f.startsWith("src/app/(auth)/") || /\/(sign-in|verify|set-up|welcome|no-access)\//.test(f));
    expect(doors.length - early.length).toBeGreaterThan(12);
    expect(doors.filter((f) => !early.includes(f) && !checks.test(text(f)))).toEqual([]);
  });
  it("counts password guesses, codes, links and downloads", () => {
    for (const [name, kind] of [["signIn", "password"], ["verifyCode", "code"], ["confirmAuthenticator", "code"], ["openInvite", "link"]]) expect(actions.find((a) => a.name === name)!.body, name).toContain(`refusal("${kind}"`);
    const downloads = code.filter((f) => f.endsWith("route.ts") && text(f).includes('activity: "downloaded"'));
    expect(downloads.length).toBe(2);
    for (const f of downloads) expect(text(f), f).toContain('refusal("download"');
  });
});

describe("the code", () => {
  it("holds no keys, and no real person’s address", () => {
    const keys = /sb_secret_[A-Za-z0-9_-]{16,}|sb_publishable_[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9]{20,}|\bsk-[A-Za-z0-9_-]{20,}|\beyJ[A-Za-z0-9_-]{20,}\.eyJ|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|postgres(ql)?:\/\/[^\s:]+:[^\s@]+@/;
    const address = /[\w.+-]+@(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail)\.\w+/i;
    expect(files.filter((f) => !/\.(png|ico|jpe?g|webp|woff2?)$|^pnpm-lock/.test(f)).filter((f) => keys.test(text(f)) || address.test(text(f)))).toEqual([]);
    expect(files.filter((f) => /(^|\/)\.env/.test(f))).toEqual([".env.example"]);
  });
  it("sends no setting to the browser, and uses the master key in one file only", () => {
    expect(code.filter((f) => text(f).includes("NEXT_PUBLIC_"))).toEqual([]);
    expect(code.filter((f) => /auth\.admin|createClient\(/.test(text(f)))).toEqual(["src/lib/supabase/admin.ts"]);
    expect(code.filter((f) => /["']use client["']/.test(text(f).slice(0, 200)) && /@\/lib\/(env|supabase|limits|receipts)["'/]|process\.env\.(?!NODE_ENV)/.test(text(f).replace(/^import type .*$/gm, "")))).toEqual([]);
  });
  it("never runs text as code, or as part of a page", () => {
    expect(code.filter((f) => /\beval\(|new Function\(|dangerouslySetInnerHTML|child_process|\.innerHTML\s*=/.test(text(f)))).toEqual([]);
  });
  it("lets no other site in, and has no unchecked webhook", () => {
    expect([...code, "next.config.ts"].filter((f) => /access-control-allow/i.test(text(f)))).toEqual([]);
    // Reading works by GET. A POST route would be the first webhook: it must check a signature, then be listed here.
    expect(code.filter((f) => f.endsWith("route.ts") && /export (async function|const) (POST|PUT|PATCH|DELETE)\b/.test(text(f)))).toEqual([]);
  });
});

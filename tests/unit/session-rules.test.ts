import { describe, expect, it } from "vitest";
import { codeExpired, hasFreshCode, isOwner, mfaAt, nextStep, safeNext, SESSION_DAYS, type Member } from "@/lib/session-rules";

const now = Math.floor(Date.now() / 1000);
const member = (over: Partial<Member> = {}): Member => ({
  user_id: "a", display_name: "Ana", role: "member", status: "active",
  access_reset_at: new Date((now - 3600) * 1000).toISOString(), ...over,
});
const full = (at = now) => ({ sub: "a", aal: "aal2", amr: [{ method: "password", timestamp: now }, { method: "totp", timestamp: at }] });

describe("nextStep", () => {
  it("lets in an active member for as long as their code lasts", () => {
    expect(nextStep(full(), member())).toBe("ok");
    expect(nextStep({ sub: "a", aal: "aal1" }, member())).toBe("verify");
    expect(nextStep(null, null)).toBe("sign-in");
    expect(nextStep(full(), null)).toBe("no-access");
    expect(nextStep(full(), member({ status: "removed" }))).toBe("no-access");
  });

  it("never asks again on a refresh, a new page or the next morning", () => {
    const long = member({ access_reset_at: new Date((now - 90 * 86400) * 1000).toISOString() });
    for (const days of [0, 1, 7, 29]) expect(nextStep(full(now - days * 86400), long), `${days} days`).toBe("ok");
  });

  it("ends the session once the code is older than the limit", () => {
    const long = member({ access_reset_at: new Date((now - 90 * 86400) * 1000).toISOString() });
    expect(nextStep(full(now - SESSION_DAYS * 86400 - 60), long)).toBe("expired");
    expect(codeExpired(full(now - SESSION_DAYS * 86400 + 60))).toBe(false);
    expect(codeExpired({ sub: "a", aal: "aal1" })).toBe(false);
  });

  it("asks for a new code after signing out everywhere", () => {
    expect(nextStep(full(now - 7200), member())).toBe("verify");
  });

  it("lets people join only from a link opened since the last reset", () => {
    const from = (method: string, timestamp: number) => ({ sub: "a", aal: "aal1", amr: [{ method, timestamp }] });
    const invited = member({ status: "invited" });
    expect(nextStep(from("otp", now), invited)).toBe("set-up");
    expect(nextStep(from("otp", now - 7200), invited)).toBe("no-access");
    expect(nextStep(from("password", now), invited)).toBe("no-access");
    expect(nextStep(full(), invited)).toBe("no-access");
  });
});

it("reads the code time only from a full session", () => {
  expect(mfaAt(full(123))).toBe(123);
  expect(mfaAt({ ...full(123), aal: "aal1" })).toBeNull();
  expect(mfaAt({ sub: "a", aal: "aal2", amr: ["totp"] })).toBeNull();
});

it("treats a code as fresh for five minutes", () => {
  expect(hasFreshCode(full(now - 290))).toBe(true);
  expect(hasFreshCode(full(now - 310))).toBe(false);
});

it("opens admin for one address only, and for nobody when none is set", () => {
  const person = (role: Member["role"]) => ({ user_id: "a", display_name: "A", role, status: "active", access_reset_at: "" }) as Member, at = (email?: unknown) => ({ sub: "a", email });
  expect(isOwner(at("Me@Example.com"), person("owner"), "me@example.com")).toBe(true);
  for (const [claims, member, set] of [
    [at("other@example.com"), person("owner"), "me@example.com"], [at("me@example.com"), person("member"), "me@example.com"], [at("me@example.com"), person("owner"), null],
    [at("me@example.com"), person("owner"), ""], [at(), person("owner"), "me@example.com"], [at(["me@example.com"]), person("owner"), "me@example.com"], [null, person("owner"), "me@example.com"], [at("me@example.com"), null, "me@example.com"],
  ] as const) expect(isOwner(claims, member, set)).toBe(false);
});

it("never sends anyone to another site", () => {
  expect(safeNext("/admin")).toBe("/admin");
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "/unknown", null, ["/admin"]]) expect(safeNext(bad)).toBe("/");
});

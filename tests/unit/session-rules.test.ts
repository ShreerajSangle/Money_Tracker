import { describe, expect, it } from "vitest";
import { hasFreshCode, mfaAt, nextStep, safeNext, type Member } from "@/lib/session-rules";

const now = Math.floor(Date.now() / 1000);
const member = (over: Partial<Member> = {}): Member => ({
  user_id: "a", display_name: "Ana", role: "member", status: "active",
  access_reset_at: new Date((now - 3600) * 1000).toISOString(), ...over,
});
const full = (at = now) => ({ sub: "a", aal: "aal2", amr: [{ method: "password", timestamp: now }, { method: "totp", timestamp: at }] });

describe("nextStep", () => {
  it("lets in only an active member with a code and recent activity", () => {
    expect(nextStep(full(), member(), true)).toBe("ok");
    expect(nextStep(full(), member(), false)).toBe("verify");
    expect(nextStep({ sub: "a", aal: "aal1" }, member(), true)).toBe("verify");
    expect(nextStep(full(now - 7200), member(), true)).toBe("verify");
    expect(nextStep(null, null, true)).toBe("sign-in");
    expect(nextStep(full(), null, true)).toBe("no-access");
    expect(nextStep(full(), member({ status: "removed" }), true)).toBe("no-access");
  });

  it("lets people join only from a link opened since the last reset", () => {
    const from = (method: string, timestamp: number) => ({ sub: "a", aal: "aal1", amr: [{ method, timestamp }] });
    const invited = member({ status: "invited" });
    expect(nextStep(from("otp", now), invited, false)).toBe("set-up");
    expect(nextStep(from("otp", now - 7200), invited, false)).toBe("no-access");
    expect(nextStep(from("password", now), invited, false)).toBe("no-access");
    expect(nextStep(full(), invited, true)).toBe("no-access");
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

it("never sends anyone to another site", () => {
  expect(safeNext("/admin")).toBe("/admin");
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil.com", "/unknown", null, ["/admin"]]) expect(safeNext(bad)).toBe("/");
});

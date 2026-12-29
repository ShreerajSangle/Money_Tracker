import { afterEach, describe, expect, it, vi } from "vitest";
import { connectionOf, rules, waitWords } from "@/lib/limit-rules";
import { hasLeaked } from "@/lib/leaked";
import { pictureSize, tooDetailed } from "@/lib/picture-size";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllGlobals());

describe("whose connection it is", () => {
  const from = (more: Record<string, string>) => connectionOf(new Headers(more));
  it("goes by the address the host reports, and by the first one when there are several", () => {
    expect(from({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })).toBe("203.0.113.7");
    expect(from({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })).toBe("198.51.100.1");
    expect(from({})).toBe("unknown");
  });
  it("counts one home as one, however many addresses its line has", () => {
    const home = from({ "x-real-ip": "2001:db8:1:2:3:4:5:6" });
    expect(from({ "x-real-ip": "2001:DB8:1:2::99" })).toBe(home);
    expect(from({ "x-real-ip": "2001:db8:1:3::99" })).not.toBe(home);
    expect(from({ "x-real-ip": "2001:db8::1" })).toBe(from({ "x-real-ip": "2001:db8:0:0:9::1" }));
    expect(from({ "x-real-ip": "::ffff:203.0.113.7" })).toBe("203.0.113.7");
  });
});

describe("limits", () => {
  it("are the ones agreed", () => {
    expect(rules).toEqual({
      password: { most: [5, 20], seconds: 900 }, code: { most: [5], seconds: 900 }, link: { most: [10], seconds: 900 },
      download: { most: [10], seconds: 3600 }, file: { most: [40], seconds: 86400 }, ai: { most: [100, 300], seconds: 86400 },
    });
  });
  it("say how long to wait in words", () => {
    expect([1, 60, 61, 840, 5400, 86400].map(waitWords)).toEqual(["a minute", "a minute", "2 minutes", "14 minutes", "2 hours", "24 hours"]);
  });
});

describe("a picture’s size, read from its first bytes", () => {
  const png = (w: number, h: number) => { const b = Buffer.alloc(33); b.write("\x89PNG\r\n\x1a\n", "latin1"); b.writeUInt32BE(13, 8); b.write("IHDR", 12, "latin1"); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  const jpg = (w: number, h: number) => { const s = Buffer.from([0xff, 0xc0, 0, 17, 8, 0, 0, 0, 0, 3]); s.writeUInt16BE(h, 5); s.writeUInt16BE(w, 7); return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 6, 1, 2, 3, 4]), s, Buffer.alloc(12)]); };
  const webp = (kind: string, body: Buffer) => Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP", "latin1"), Buffer.from(kind, "latin1"), Buffer.alloc(4), body, Buffer.alloc(8)]);
  const large = Buffer.alloc(10); large.writeUIntLE(1599, 4, 3); large.writeUIntLE(1199, 7, 3);
  const lossy = Buffer.from([0, 0, 0, 0x9d, 0x01, 0x2a, 0, 0, 0, 0]); lossy.writeUInt16LE(640, 6); lossy.writeUInt16LE(480, 8);
  const exact = Buffer.alloc(5); exact[0] = 0x2f; exact.writeUInt32LE(((480 - 1) << 14) | (640 - 1), 1);
  it("knows each kind of photo", () => {
    expect(pictureSize(png(80, 120), "png")).toEqual([80, 120]);
    expect(pictureSize(jpg(1600, 1200), "jpg")).toEqual([1600, 1200]);
    expect(pictureSize(webp("VP8X", large), "webp")).toEqual([1600, 1200]);
    expect(pictureSize(webp("VP8 ", lossy), "webp")).toEqual([640, 480]);
    expect(pictureSize(webp("VP8L", exact), "webp")).toEqual([640, 480]);
  });
  it("refuses a small file that would unpack into a huge picture, and one that hides its size", () => {
    expect(tooDetailed(png(4000, 3000), "png")).toBe(false);
    for (const bad of [png(60000, 60000), png(20000, 10), png(0, 10), png(80, 120).subarray(0, 20)]) expect(tooDetailed(bad, "png")).toBe(true);
    for (const bad of [jpg(30000, 30000), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]), Buffer.from([0xff, 0xd8, 0xff])]) expect(tooDetailed(bad, "jpg")).toBe(true);
    expect(tooDetailed(webp("NOPE", large), "webp")).toBe(true);
  });
});

describe("passwords from known leaks", () => {
  // SHA-1 of "password" is 5BAA6 1E4C9B93F3F0682250B6CF8331B7EE68FD8.
  const answer = (body: string, status = 200) => { const asked = vi.fn(async (...sent: unknown[]) => { void sent; return new Response(body, { status }); }); vi.stubGlobal("fetch", asked); return asked; };
  it("asks with five characters of a scrambled form and nothing else", async () => {
    const asked = answer("0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365");
    expect(await hasLeaked("password")).toBe(true);
    const [url, options] = asked.mock.calls[0];
    expect(String(url)).toMatch(/\/range\/5BAA6$/);
    expect(JSON.stringify(options)).not.toMatch(/password|1E4C9/i);
  });
  it("ignores the padding rows, and doesn’t stop anyone joining when the service is down", async () => {
    answer("1E4C9B93F3F0682250B6CF8331B7EE68FD8:0"); expect(await hasLeaked("password")).toBe(false);
    vi.spyOn(console, "error").mockImplementation(() => {});
    answer("", 503); expect(await hasLeaked("password")).toBe(false);
    vi.stubGlobal("fetch", async () => { throw new Error("no network"); }); expect(await hasLeaked("password")).toBe(false);
  });
});

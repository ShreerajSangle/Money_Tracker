// A stand-in for Supabase, for tests only. Login is imitated here, but data requests
// run through the real migrations in a local Postgres, so the real privacy rules apply.
import { createHash, createHmac, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const root = join(import.meta.dirname, "../..");
const now = () => Math.floor(Date.now() / 1000);

export function totp(secret, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}

/** `demo` adds people who can already sign in, all with one fixed code: { code, people: [{ name, role, email, password }] }. */
export async function startFakeSupabase(port, secretKey, demo) {
  const db = new PGlite();
  await db.exec(readFileSync(join(root, "tests/db/supabase-stub.sql"), "utf8"));
  const dir = join(root, "supabase/migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));

  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...createPublicKey(privateKey).export({ format: "jwk" }), kid: "test", alg: "ES256", use: "sig", key_ops: ["verify"] };
  const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
  const users = new Map(), sessions = new Map(), links = new Map();
  for (const { name, role, email, password } of demo?.people ?? []) {
    const u = { id: randomUUID(), email, password, created_at: new Date().toISOString(), factors: [{ id: randomUUID(), status: "verified", friendly_name: "Demo phone", secret: "A".repeat(32) }] };
    users.set(u.id, u);
    await db.query("insert into auth.users (id, email) values ($1, $2)", [u.id, email]);
    await db.query("insert into members (user_id, display_name, role, status) values ($1, $2, $3, 'active')", [u.id, name, role]);
    if (role === "owner") await db.query("select set_owner_email($1)", [email]);
  }

  const publicUser = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, app_metadata: {}, user_metadata: {}, created_at: u.created_at,
    factors: u.factors.map(({ id, status, friendly_name }) => ({ id, status, friendly_name, factor_type: "totp", created_at: u.created_at, updated_at: u.created_at })) });
  const issue = (s) => {
    const u = users.get(s.user), exp = now() + 3600;
    const body = `${b64({ alg: "ES256", typ: "JWT", kid: "test" })}.${b64({ iss: `http://localhost:${port}/auth/v1`, aud: "authenticated", role: "authenticated", sub: u.id, email: u.email, session_id: s.id, iat: now(), exp, aal: s.aal, amr: s.amr })}`;
    const jwt = `${body}.${sign("sha256", Buffer.from(body), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
    s.refresh = randomBytes(12).toString("hex");
    return { access_token: jwt, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: s.refresh, user: publicUser(u) };
  };
  const open = (u, method) => {
    const s = { id: randomUUID(), user: u.id, aal: "aal1", amr: [{ method, timestamp: now() }] };
    sessions.set(s.id, s);
    return issue(s);
  };
  const fail = (status, code) => ({ status, body: { code: status, error_code: code, msg: code } });

  async function rest(req, url, body, claims, admin) {
    const name = url.pathname.replace("/rest/v1/", "");
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : ""]);
      await tx.exec(`set local role ${admin ? "service_role" : claims ? "authenticated" : "anon"}`);
      if (name.startsWith("rpc/")) {
        const keys = Object.keys(body ?? {});
        const { rows } = await tx.query(`select to_jsonb(public.${name.slice(4)}(${keys.map((k, i) => `${k} => $${i + 1}`).join(",")})) as said`, Object.values(body ?? {}));
        return rows[0]?.said === null ? { status: 204 } : { status: 200, body: rows[0].said };
      }
      const params = [], where = [];
      const operators = { eq: "=", neq: "<>", gte: ">=", lte: "<=", ilike: "ilike" };
      for (const [k, v] of url.searchParams) {
        if (["select", "order", "limit", "offset", "columns"].includes(k)) continue;
        const [, op, value] = v.match(/^(\w+)\.(.*)$/s);
        if (op === "in") { params.push(value.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, ""))); where.push(`${k}::text = any($${params.length})`); continue; }
        if (op === "is" && value === "null") { where.push(`${k} is null`); continue; }
        if (!operators[op]) throw new Error(`the stand-in does not know the filter ${op}`);
        params.push(value); where.push(`${k}::text ${operators[op]} $${params.length}`);
      }
      const filter = where.length ? ` where ${where.join(" and ")}` : "";
      const cols = url.searchParams.get("select") ?? "*";
      if (req.method === "HEAD") return { status: 200, range: `*/${(await tx.query(`select count(*)::int as n from ${name}${filter}`, params)).rows[0].n}` };
      if (req.method === "GET") {
        const order = (url.searchParams.get("order") ?? "").split(",").filter(Boolean).map((o) => o.split(".").join(" ")).join(", ");
        const page = `limit ${Math.min(1000, Number(url.searchParams.get("limit") ?? 1000))} offset ${Number(url.searchParams.get("offset") ?? 0)}`;
        // As JSON from Postgres itself, so dates and numbers look just as they do from Supabase.
        const { rows } = await tx.query(`select coalesce(jsonb_agg(to_jsonb(q)), '[]') as list from (select ${cols} from ${name}${filter}${order ? ` order by ${order}` : ""} ${page}) q`, params);
        return { status: 200, body: rows[0].list };
      }
      if (req.method === "DELETE") {
        if (!url.searchParams.has("select")) { await tx.query(`delete from ${name}${filter}`, params); return { status: 204 }; }
        return { status: 200, body: (await tx.query(`delete from ${name}${filter} returning ${cols}`, params)).rows };
      }
      const keys = [...new Set([body].flat().flatMap(Object.keys))];
      if (req.method === "POST") {
        // One statement for every row, so all of them are saved or none.
        const values = [body].flat().map((row) => `(${keys.map((k) => { params.push(row[k] ?? null); return `$${params.length}`; })})`);
        await tx.query(`insert into ${name} (${keys}) values ${values}`, params);
        return { status: 201 };
      }
      if (req.method === "PATCH") {
        const set = keys.map((k) => { params.push(body[k]); return `${k} = $${params.length}`; });
        const { rows } = await tx.query(`update ${name} set ${set}${filter} returning ${cols}`, params);
        return { status: 200, body: rows };
      }
      return { status: 405 };
    }).catch((e) => ({ status: e.code === "42501" ? 403 : 400, body: { code: e.code, message: e.message } }));
  }

  // Files, guarded by the real storage rules from the migration.
  async function storage(req, path, raw, claims, admin) {
    return db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [claims ? JSON.stringify(claims) : ""]);
      await tx.exec(`set local role ${admin ? "service_role" : claims ? "authenticated" : "anon"}`);
      const [bucket, ...rest] = path.split("/"), name = decodeURIComponent(rest.join("/"));
      if (req.method === "POST" && bucket === "list") {
        const { prefix, limit, offset } = JSON.parse(raw);
        return { status: 200, body: (await tx.query("select substr(name, length($2) + 2) as name from storage.objects where bucket_id = $1 and starts_with(name, $2 || '/') order by name limit $3 offset $4", [name, prefix, limit, offset])).rows };
      }
      if (req.method === "POST") { await tx.query("insert into storage.objects (bucket_id, name, content, mime, metadata) values ($1, $2, $3, $4, $5)", [bucket, name, raw, req.headers["content-type"], { size: raw.length }]); return { status: 200, body: { Key: path, Id: randomUUID() } }; }
      if (req.method === "DELETE") { return { status: 200, body: (await tx.query("delete from storage.objects where bucket_id = $1 and name = any($2) returning name", [bucket, JSON.parse(raw).prefixes])).rows }; }
      const { rows: [file] } = await tx.query("select content, mime from storage.objects where bucket_id = $1 and name = $2", [bucket, name]);
      return file ? { status: 200, file } : { status: 404, body: { statusCode: "404", error: "not_found", message: "not found" } };
    }).catch((e) => ({ status: 403, body: { statusCode: "403", error: "Unauthorized", message: e.message } }));
  }

  async function auth(req, path, url, body, claims, admin) {
    const session = claims && sessions.get(claims.session_id);
    const user = session && users.get(session.user);
    if (path === "/.well-known/jwks.json") return { status: 200, body: { keys: [jwk] } };
    if (path === "/token" && url.searchParams.get("grant_type") === "password") {
      const u = [...users.values()].find((x) => x.email === body.email && x.password && x.password === body.password && !x.banned);
      return u ? { status: 200, body: open(u, "password") } : fail(400, "invalid_credentials");
    }
    if (path === "/token") {
      const s = [...sessions.values()].find((x) => x.refresh === body.refresh_token);
      return s && users.has(s.user) && !users.get(s.user).banned ? { status: 200, body: issue(s) } : fail(400, "refresh_token_not_found");
    }
    if (path === "/verify") {
      const link = links.get(body.token_hash);
      if (!link || link.type !== body.type || link.expires < now()) return fail(403, "otp_expired");
      links.delete(body.token_hash);
      return { status: 200, body: open(users.get(link.user), "otp") };
    }
    if (path.startsWith("/admin/")) {
      if (!admin) return fail(403, "not_admin");
      if (path === "/admin/generate_link") {
        let u = [...users.values()].find((x) => x.email === body.email);
        if (body.type === "invite") {
          if (u) return fail(422, "email_exists");
          u = { id: randomUUID(), email: body.email, factors: [], created_at: new Date().toISOString() };
          users.set(u.id, u);
          await db.query("insert into auth.users (id, email) values ($1, $2)", [u.id, u.email]);
        }
        const token = randomBytes(28).toString("hex");
        links.set(token, { user: u.id, type: body.type, expires: now() + 86400 });
        return { status: 200, body: { ...publicUser(u), hashed_token: token, verification_type: body.type, action_link: "", email_otp: "", redirect_to: "" } };
      }
      const [, , , id, , factor] = path.split("/");
      if (!id && req.method === "GET") return { status: 200, body: { users: url.searchParams.get("page") === "1" ? [...users.values()].map(publicUser) : [] } };
      if (!id) {
        if ([...users.values()].some((x) => x.id === body.id || x.email === body.email)) return fail(422, "email_exists");
        const made = { id: body.id, email: body.email, password: body.password, banned: !!body.ban_duration, factors: [], created_at: new Date().toISOString() };
        users.set(made.id, made);
        await db.query("insert into auth.users (id, email) values ($1, $2)", [made.id, made.email]);
        return { status: 200, body: publicUser(made) };
      }
      const u = users.get(id);
      if (req.method === "DELETE" && !factor) { users.delete(id); await db.query("delete from auth.users where id = $1", [id]); return { status: 200, body: {} }; }
      if (path.includes("/factors")) {
        if (req.method === "DELETE") u.factors = u.factors.filter((f) => f.id !== factor);
        return { status: 200, body: req.method === "DELETE" ? { id: factor } : publicUser(u).factors };
      }
      if (req.method === "PUT") { if (body.password) u.password = body.password; if (body.ban_duration) u.banned = body.ban_duration !== "none"; }
      return { status: 200, body: publicUser(u) };
    }
    if (!user) return fail(401, "no_session");
    if (path === "/user") { if (req.method === "PUT" && body.password) user.password = body.password; return { status: 200, body: publicUser(user) }; }
    if (path === "/logout") { for (const s of [...sessions.values()]) if (s.id === session.id || (url.searchParams.get("scope") === "global" && s.user === user.id)) sessions.delete(s.id); return { status: 204 }; }
    if (path === "/factors") {
      const secret = [...randomBytes(32)].map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[b % 32]).join("");
      const f = { id: randomUUID(), status: "unverified", friendly_name: body.friendly_name, secret };
      user.factors.push(f);
      return { status: 200, body: { id: f.id, type: "totp", friendly_name: f.friendly_name, totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h4v4H0zM6 0h4v4H6zM0 6h4v4H0zM6 6h2v2H6z"/></svg>', secret, uri: "otpauth://totp/test" } } };
    }
    const [, , id, step] = path.split("/");
    const f = user.factors.find((x) => x.id === id);
    if (!f) return fail(404, "mfa_factor_not_found");
    if (req.method === "DELETE") { user.factors = user.factors.filter((x) => x !== f); return { status: 200, body: { id } }; }
    if (step === "challenge") return { status: 200, body: { id: randomUUID(), type: "totp", expires_at: now() + 300 } };
    if (body.code !== demo?.code && ![0, -30000].some((d) => totp(f.secret, Date.now() + d) === body.code)) return fail(422, "mfa_verification_failed");
    f.status = "verified"; session.aal = "aal2";
    session.amr = [...session.amr.filter((a) => a.method !== "totp"), { method: "totp", timestamp: now() }];
    return { status: 200, body: issue(session) };
  }

  const server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    // The list of leaked passwords. Here only this one has leaked.
    if (req.url.startsWith("/range/")) { const h = createHash("sha1").update("password123456789").digest("hex").toUpperCase(); return res.end(req.url.endsWith(h.slice(0, 5)) ? `${h.slice(5)}:12` : `${"0".repeat(35)}:0`); }
    const raw = Buffer.concat(chunks), files = req.url.startsWith("/storage/v1/object/");
    const body = raw.length && !files ? JSON.parse(raw) : undefined, url = new URL(req.url, `http://localhost:${port}`);
    const token = (req.headers.authorization ?? "").replace("Bearer ", "");
    const admin = req.headers.apikey === secretKey;
    const claims = token.split(".").length === 3 ? JSON.parse(Buffer.from(token.split(".")[1], "base64url")) : null;
    let out;
    try { out = files ? await storage(req, url.pathname.replace("/storage/v1/object/", ""), raw, claims, admin) : url.pathname.startsWith("/rest/") ? await rest(req, url, body, claims, admin) : await auth(req, url.pathname.replace("/auth/v1", ""), url, body, claims, admin); }
    catch (e) { console.error("fake supabase:", req.method, url.pathname, e); out = fail(500, "fake_crashed"); }
    if (out.file) { res.writeHead(200, { "content-type": out.file.mime }); return res.end(out.file.content); }
    res.writeHead(out.status, { "content-type": "application/json", ...(out.range && { "content-range": out.range }), "x-supabase-api-version": "2024-01-01" });
    res.end(out.body === undefined ? undefined : JSON.stringify(out.body));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  /** Makes everyone's codes look this many days older, as if they had stayed away. */
  const age = (days) => { for (const s of sessions.values()) for (const a of s.amr) a.timestamp -= days * 86400; };
  return { db, age, close: () => { server.close(); server.closeAllConnections(); return db.close(); } };
}

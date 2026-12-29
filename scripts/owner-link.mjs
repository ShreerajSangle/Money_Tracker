// Creates your own one-time link: the first time, or to recover if you lose every device.
//   node --env-file=.env.local scripts/owner-link.mjs you@example.com "Your name"
//   node --env-file=.env.local scripts/owner-link.mjs --recover
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SECRET_KEY, SITE_URL } = process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || !SITE_URL) {
  console.error("Fill in .env.local first. See .env.example.");
  process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const ok = ({ data, error }) => { if (error) { console.error(error.message); process.exit(1); } return data; };
const show = (type, token) => console.log(`\nOpen this once, within the hour. Don't share it:\n\n${SITE_URL.replace(/\/$/, "")}/welcome#${type}.${token}\n`);

const [first, name] = process.argv.slice(2);
const owner = ok(await db.from("members").select("user_id").eq("role", "owner").maybeSingle());

if (first === "--recover") {
  if (!owner) { console.error("There is no owner yet."); process.exit(1); }
  const id = owner.user_id;
  ok(await db.from("members").update({ status: "invited", access_reset_at: new Date().toISOString() }).eq("user_id", id));
  await db.from("activity_log").insert({ user_id: id, kind: "access_reset" });
  for (const f of ok(await db.auth.admin.mfa.listFactors({ userId: id })).factors) ok(await db.auth.admin.mfa.deleteFactor({ id: f.id, userId: id }));
  ok(await db.auth.admin.updateUserById(id, { password: randomBytes(36).toString("base64url") }));
  const { user } = ok(await db.auth.admin.getUserById(id));
  show("recovery", ok(await db.auth.admin.generateLink({ type: "recovery", email: user.email })).properties.hashed_token);
} else {
  if (owner) { console.error("An owner already exists. Use --recover to get back in."); process.exit(1); }
  if (!first?.includes("@") || !name) { console.error('Usage: owner-link.mjs you@example.com "Your name"'); process.exit(1); }
  const { user, properties } = ok(await db.auth.admin.generateLink({ type: "invite", email: first }));
  const added = await db.from("members").insert({ user_id: user.id, display_name: name, role: "owner" });
  if (added.error) { await db.auth.admin.deleteUser(user.id); ok(added); }
  // Admin opens only for this address, so it has to be known before the link is used.
  const known = await db.rpc("set_owner_email", { address: first });
  if (known.error) { await db.auth.admin.deleteUser(user.id); ok(known); }
  show("invite", properties.hashed_token);
  console.log("Set OWNER_EMAIL to the same address in .env.local and in Vercel. Until then, Admin stays closed.\n");
}

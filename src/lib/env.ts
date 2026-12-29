import "server-only";

function read(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing setting: ${name}. See .env.example.`);
  return value;
}

export const env = {
  get supabaseUrl() { return read("SUPABASE_URL"); },
  get publishableKey() { return read("SUPABASE_PUBLISHABLE_KEY"); },
  get secretKey() { return read("SUPABASE_SECRET_KEY"); },
  /** Without it, photos can’t be read and everything else still works. */
  get groqKey() { const key = process.env.GROQ_API_KEY?.trim(); return key && key !== "paste-your-key-here" ? key : null; },
  /** Sorts text into payments. Photos need a model that can see, set in smart/groq.ts. */
  /** The first one answers. The next is asked only if it can't. */
  get groqModels() { const set = (process.env.DEFAULT_MODELS ?? "").split(",").map((m) => m.trim()).filter(Boolean); return set.length ? set : ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]; },
  get groqUrl() { return (process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, ""); },
  /** The only address that opens Admin. Kept out of the code, which may be public. Without it, Admin is closed to everyone. */
  get ownerEmail() { return process.env.OWNER_EMAIL?.trim().toLowerCase() || null; },
  /** Shown on the Contact page. Without it, the page sends people to whoever invited them. */
  get contactEmail() { return process.env.CONTACT_EMAIL?.trim() || null; },
  get siteUrl() { return read("SITE_URL").replace(/\/$/, ""); },
};

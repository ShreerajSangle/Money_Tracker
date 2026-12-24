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
  get groqModel() { return process.env.DEFAULT_MODELS?.split(",")[0].trim() || "openai/gpt-oss-20b"; },
  get groqUrl() { return (process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, ""); },
  get siteUrl() { return read("SITE_URL").replace(/\/$/, ""); },
};

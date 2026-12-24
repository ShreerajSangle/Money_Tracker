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
  get siteUrl() { return read("SITE_URL").replace(/\/$/, ""); },
};

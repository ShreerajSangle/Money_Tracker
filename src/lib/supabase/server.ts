import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

/** Supabase is only ever called from the server, so scripts in the browser never need these. */
export const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

/** Acts as the signed-in person. The database's privacy rules apply. */
export async function userClient() {
  const jar = await cookies();
  return createServerClient(env.supabaseUrl, env.publishableKey, {
    cookieOptions,
    cookies: {
      getAll: () => jar.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) jar.set(name, value, options);
        } catch {
          // Pages cannot set cookies while rendering. src/proxy.ts has already refreshed them.
        }
      },
    },
  });
}

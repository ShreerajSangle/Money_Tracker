import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ACTIVE_COOKIE, IDLE_SECONDS, mfaAt, type Claims } from "@/lib/session-rules";

const open = ["/sign-in", "/welcome"];
const beforeMfa = ["/verify", "/set-up", "/no-access"];
const under = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));
const secure = process.env.NODE_ENV === "production";

function contentPolicy(nonce: string) {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'", // chart sizes and motion set inline positions
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(process.env.SITE_URL?.startsWith("https:") ? ["upgrade-insecure-requests"] : []), // a local test build has no https
  ].join("; ");
}

/**
 * Refreshes the session, sends people to the right door, and sets the script policy.
 * This is a convenience layer: pages, actions and the database each check again.
 */
export async function proxy(request: NextRequest) {
  const policy = contentPolicy(btoa(crypto.randomUUID()));
  const path = request.nextUrl.pathname;
  const refreshed: { name: string; value: string; options: object }[] = [];

  const supabase = createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions: { httpOnly: true, secure, sameSite: "lax", path: "/" },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list) {
        for (const { name, value, options } of list) {
          request.cookies.set(name, value);
          refreshed.push({ name, value, options });
        }
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const claims = (data?.claims ?? null) as Claims | null;

  const finish = (response: NextResponse) => {
    for (const { name, value, options } of refreshed) response.cookies.set(name, value, options);
    response.headers.set("Content-Security-Policy", policy);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  };
  const go = (to: string, next?: string) => {
    const url = new URL(to, request.url);
    if (next && next !== "/") url.searchParams.set("next", next);
    return finish(NextResponse.redirect(url, 303));
  };

  const cleared = claims !== null && mfaAt(claims) !== null;
  const active = request.cookies.has(ACTIVE_COOKIE);
  if (!under(path, open)) {
    if (!claims) return go("/sign-in");
    if (!under(path, beforeMfa) && !(cleared && active)) return go("/verify", path);
  }

  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy); // Next.js reads the nonce from here
  const response = finish(NextResponse.next({ request: { headers } }));

  // Real visits keep the session awake. Background prefetches do not.
  if (cleared && active && !request.headers.has("next-router-prefetch") && request.headers.get("purpose") !== "prefetch") {
    response.cookies.set(ACTIVE_COOKIE, "1", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: IDLE_SECONDS });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|manifest.webmanifest).*)"],
};

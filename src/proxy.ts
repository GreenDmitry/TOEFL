import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isOwnerEmail } from "@/lib/api/owner";
import { cleanEnv } from "@/lib/env-clean";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/public-env";

/**
 * Runs before every page/API request (static assets excluded by the matcher):
 * - refreshes the Supabase session cookie,
 * - redirects signed-out (or non-owner) page requests to /login,
 * - rejects signed-out /api calls early (route handlers re-check everything).
 */
const PUBLIC_PATHS = ["/login", "/~offline", "/.well-known"];
/** API routes that authenticate on their own (OAuth for AI assistants), or are public discovery documents. */
const PUBLIC_API = ["/api/mcp", "/api/oauth/metadata", "/api/oauth/resource", "/api/oauth/register", "/api/oauth/token"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims() verifies the JWT and refreshes an expired session.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const signedIn = Boolean(claims?.sub);
  const owner = signedIn && isOwnerEmail(claims?.email as string | undefined, cleanEnv(process.env.OWNER_EMAIL));
  const { pathname } = request.nextUrl;

  if (PUBLIC_API.includes(pathname)) return response;
  if (pathname.startsWith("/api/")) {
    if (!signedIn) return NextResponse.json({ status: 401, error: "unauthenticated" }, { status: 401 });
    if (!owner) return NextResponse.json({ status: 403, error: "forbidden" }, { status: 403 });
    return response;
  }

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
  if (!isPublic && !owner) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = signedIn ? "?error=not_owner" : "";
    // keep the query too: the AI-assistant consent page needs its OAuth parameters back after login
    if (!signedIn && pathname !== "/") url.searchParams.set("next", pathname + request.nextUrl.search);
    const redirect = NextResponse.redirect(url);
    // keep refreshed/cleared auth cookies on the redirect
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  if (pathname === "/login" && owner) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: [
    // everything except static files, the service worker, manifest and icons
    "/((?!_next/static|_next/image|sw\\.js|manifest\\.webmanifest|icons/|favicon\\.ico|apple-touch-icon\\.png|robots\\.txt).*)",
  ],
};

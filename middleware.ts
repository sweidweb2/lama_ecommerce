import { NextRequest, NextResponse } from "next/server";
import { createSupabaseMiddlewareClient } from "@/lib/supabase/middleware";
import { ROLES } from "@/lib/constants/roles";
import { ROUTES } from "@/lib/constants/routes";
import {
  GUEST_SESSION_COOKIE,
} from "@/lib/auth/guest-session.constants";
import { resolveGuestSessionCookie } from "@/lib/auth/apply-guest-session-cookie";
import { isInvalidRefreshTokenError } from "@/lib/auth/refresh-token";
import type { Profile } from "@/types/user";
import {
  SESSION_PROFILE_HEADER,
  signSessionProfile,
} from "@/lib/auth/session-profile-header";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";

/**
 * Ensure a guest_session_id cookie exists on storefront routes.
 * Valid cookies are rewritten to slide maxAge; missing/invalid cookies are minted.
 * Doing this here avoids Server Actions writing cookies later (which soft-refresh RSC pages).
 */
function ensureGuestSessionCookie(
  request: NextRequest,
  response: NextResponse,
): NextResponse {
  const existing = request.cookies.get(GUEST_SESSION_COOKIE)?.value;
  const decision = resolveGuestSessionCookie(existing);
  response.cookies.set(GUEST_SESSION_COOKIE, decision.value, decision.options);
  return response;
}

function copyCookies(from: NextResponse, to: NextResponse) {
  from.cookies.getAll().forEach((cookie) => {
    to.cookies.set(cookie.name, cookie.value);
  });
}

/**
 * Sign out inactive session and redirect to login with reason=inactive.
 */
async function rejectInactiveHtml(
  request: NextRequest,
  supabase: SupabaseClient<Database>,
  sessionResponse: NextResponse,
): Promise<NextResponse> {
  await supabase.auth.signOut();
  const loginUrl = new URL(ROUTES.LOGIN, request.url);
  loginUrl.searchParams.set("reason", "inactive");
  const redirectResponse = NextResponse.redirect(loginUrl);
  copyCookies(sessionResponse, redirectResponse);
  return redirectResponse;
}

/**
 * Sign out inactive session and return JSON 403 for admin APIs.
 */
async function rejectInactiveApi(
  supabase: SupabaseClient<Database>,
  sessionResponse: NextResponse,
): Promise<NextResponse> {
  await supabase.auth.signOut();
  const jsonResponse = NextResponse.json(
    { error: "Account inactive" },
    { status: 403 },
  );
  copyCookies(sessionResponse, jsonResponse);
  return jsonResponse;
}

/**
 * Refresh/validate the auth session on every request (writes cookies on response).
 * Clears local session cookies when the refresh token is missing/invalid so
 * Server Components and the browser client do not keep retrying a dead token.
 */
type SessionProfile = Pick<Profile, "id" | "role" | "is_active">;

async function refreshSession(
  request: NextRequest,
  { withProfile = true }: { withProfile?: boolean } = {},
) {
  const { supabase, response, requestHeaders } =
    createSupabaseMiddlewareClient(request);

  try {
    // getClaims verifies the JWT locally when the project uses asymmetric
    // signing keys (no Auth-server round trip); it falls back to a server
    // check otherwise. It also refreshes an expiring session.
    const { data: claimsData, error: authError } =
      await supabase.auth.getClaims();

    if (isInvalidRefreshTokenError(authError)) {
      await supabase.auth.signOut({ scope: "local" });
      return { profile: null, user: null, response, supabase, requestHeaders };
    }

    const userId = claimsData?.claims?.sub;
    if (authError || !userId) {
      return { profile: null, user: null, response, supabase, requestHeaders };
    }
    const user = { id: userId };

    // Routes that only need the session refreshed skip the profile query.
    if (!withProfile) {
      return { profile: null, user, response, supabase, requestHeaders };
    }

    // role + is_active drive routing; id is forwarded to admin pages.
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id, role, is_active")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileError || !profile) {
      return { profile: null, user, response, supabase, requestHeaders };
    }

    return {
      profile: profile as SessionProfile,
      user,
      response,
      supabase,
      requestHeaders,
    };
  } catch (err) {
    if (isInvalidRefreshTokenError(err as { message?: string })) {
      await supabase.auth.signOut({ scope: "local" });
    }
    return { profile: null, user: null, response, supabase, requestHeaders };
  }
}

/**
 * Forward the verified admin profile to the page as a signed request header,
 * so requireAdmin() does not have to load it again. Keeps refreshed cookies.
 */
async function forwardSessionProfile(
  request: NextRequest,
  response: NextResponse,
  requestHeaders: Headers,
  userId: string,
  profile: SessionProfile,
): Promise<NextResponse> {
  const signed = await signSessionProfile({
    id: profile.id,
    user_id: userId,
    role: profile.role,
    is_active: profile.is_active,
  });
  if (!signed) return response;

  requestHeaders.set(SESSION_PROFILE_HEADER, signed);
  // Pass on any cookies refreshed above so the page sees the new session.
  const cookieHeader = request.headers.get("cookie");
  if (cookieHeader) requestHeaders.set("cookie", cookieHeader);
  const next = NextResponse.next({ request: { headers: requestHeaders } });
  response.cookies.getAll().forEach((cookie) => next.cookies.set(cookie));
  return next;
}

/**
 * Middleware helper: Get the current user's profile and role from session.
 * Returns supabase so inactive handling can sign out on the same client.
 */
async function getProfileFromSession(request: NextRequest) {
  return refreshSession(request);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // API routes — explicit policy (JSON for admin APIs, not HTML redirects)
  if (pathname.startsWith("/api")) {
    if (pathname.startsWith("/api/auth")) {
      // Refresh/clear auth cookies so profile endpoints see a consistent session
      const { response } = await refreshSession(request, { withProfile: false });
      return response;
    }

    if (pathname.startsWith("/api/admin")) {
      const { profile, user, response, supabase, requestHeaders } =
        await getProfileFromSession(request);

      if (!user || !profile) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      if (!profile.is_active) {
        return rejectInactiveApi(supabase, response);
      }

      if (profile.role !== ROLES.ADMIN) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      return forwardSessionProfile(request, response, requestHeaders, user.id, profile);
    }

    // Other /api/* — still refresh so stale tokens are cleared
    const { response } = await refreshSession(request, { withProfile: false });
    return response;
  }

  // Logged-in users cannot open login / signup until they log out
  const isAuthEntryPage =
    pathname === ROUTES.LOGIN ||
    pathname === ROUTES.SIGNUP ||
    pathname.startsWith(`${ROUTES.LOGIN}/`) ||
    pathname.startsWith(`${ROUTES.SIGNUP}/`);

  if (isAuthEntryPage) {
    const { profile, user, response } = await getProfileFromSession(request);
    if (user && profile?.is_active) {
      const destination =
        profile.role === ROLES.ADMIN ? ROUTES.ADMIN_HOME : ROUTES.HOME;
      const redirectResponse = NextResponse.redirect(
        new URL(destination, request.url),
      );
      // Preserve any session cookies refreshed by getProfileFromSession
      copyCookies(response, redirectResponse);
      return redirectResponse;
    }
    return ensureGuestSessionCookie(request, response);
  }

  // Public routes - no protection needed (storefront, other auth pages, etc.)
  const isPublicRoute =
    pathname === "/" ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/products") ||
    pathname.startsWith("/search");

  if (isPublicRoute) {
    const { response } = await refreshSession(request, { withProfile: false });
    return ensureGuestSessionCookie(request, response);
  }

  // Cart — guests and customers only; admins are redirected to the panel
  if (pathname.startsWith("/cart")) {
    const { profile, user, response } = await getProfileFromSession(request);
    if (user && profile?.is_active && profile.role === ROLES.ADMIN) {
      const redirectResponse = NextResponse.redirect(
        new URL(ROUTES.ADMIN_HOME, request.url),
      );
      copyCookies(response, redirectResponse);
      return redirectResponse;
    }
    return ensureGuestSessionCookie(request, response);
  }

  // Wishlist — guests and customers only; admins are redirected to the panel
  if (pathname.startsWith("/wishlist")) {
    const { profile, user, response } = await getProfileFromSession(request);
    if (user && profile?.is_active && profile.role === ROLES.ADMIN) {
      const redirectResponse = NextResponse.redirect(
        new URL(ROUTES.ADMIN_HOME, request.url),
      );
      copyCookies(response, redirectResponse);
      return redirectResponse;
    }
    return ensureGuestSessionCookie(request, response);
  }

  // Guest order history / details — mint cookie on cold hits (does not recover expired sessions)
  if (
    pathname.startsWith("/orders") ||
    pathname.startsWith("/order_details")
  ) {
    const { response } = await refreshSession(request, { withProfile: false });
    return ensureGuestSessionCookie(request, response);
  }

  // Account routes - customers only; admins use /admin/account
  if (pathname.startsWith("/account")) {
    const { profile, user, response, supabase } =
      await getProfileFromSession(request);

    if (!user || !profile) {
      const loginUrl = new URL(ROUTES.LOGIN, request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (!profile.is_active) {
      return rejectInactiveHtml(request, supabase, response);
    }

    if (profile.role === ROLES.ADMIN) {
      const redirectResponse = NextResponse.redirect(
        new URL(ROUTES.ADMIN_ACCOUNT, request.url),
      );
      copyCookies(response, redirectResponse);
      return redirectResponse;
    }

    return response;
  }

  // Profile routes - only the profile owner (logged-in user) or an admin may access
  // /profile* redirects to /account; still require auth + is_active
  if (pathname.startsWith("/profile")) {
    const { profile, user, response, supabase } =
      await getProfileFromSession(request);

    if (!user || !profile) {
      const loginUrl = new URL(ROUTES.LOGIN, request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (!profile.is_active) {
      return rejectInactiveHtml(request, supabase, response);
    }

    return response;
  }

  // Admin routes - require active admin role
  if (pathname.startsWith("/admin")) {
    const { profile, user, response, supabase, requestHeaders } =
      await getProfileFromSession(request);

    if (!user || !profile) {
      const loginUrl = new URL(ROUTES.LOGIN, request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    if (!profile.is_active) {
      return rejectInactiveHtml(request, supabase, response);
    }

    if (profile.role !== ROLES.ADMIN) {
      return NextResponse.redirect(new URL("/", request.url));
    }

    return forwardSessionProfile(request, response, requestHeaders, user.id, profile);
  }

  // Default: allow access (for any other routes)
  const { response } = await refreshSession(request, { withProfile: false });
  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public image files
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

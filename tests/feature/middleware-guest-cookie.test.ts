import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GUEST_SESSION_COOKIE } from "@/lib/auth/guest-session.constants";

let claimsSub: string | null = null;

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({
        data: claimsSub ? { claims: { sub: claimsSub } } : null,
        error: null,
      }),
      signOut: async () => ({ error: null }),
    },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data: { id: "p1", role: "customer", is_active: true },
          error: null,
        }),
      };
      return q;
    },
  }),
}));

const EXISTING = "11111111-2222-4333-8444-555555555555";

function guestCookie(res: Response): string | undefined {
  return (res as unknown as { cookies: { get: (n: string) => { value: string } | undefined } })
    .cookies.get(GUEST_SESSION_COOKIE)?.value;
}

describe("middleware guest_session_id cookie", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    claimsSub = null;
  });

  it("mints a guest cookie for signed-out visitors", async () => {
    const { middleware } = await import("@/middleware");
    const res = await middleware(new NextRequest("https://shop.test/products"));
    expect(guestCookie(res)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("does not mint a guest cookie for signed-in users", async () => {
    claimsSub = "u1";
    const { middleware } = await import("@/middleware");
    for (const path of ["/products", "/cart", "/wishlist", "/orders"]) {
      const res = await middleware(new NextRequest(`https://shop.test${path}`));
      expect(guestCookie(res), path).toBeUndefined();
    }
  });

  it("keeps an existing guest cookie alive for signed-in users", async () => {
    claimsSub = "u1";
    const { middleware } = await import("@/middleware");
    const res = await middleware(
      new NextRequest("https://shop.test/products", {
        headers: { cookie: `${GUEST_SESSION_COOKIE}=${EXISTING}` },
      }),
    );
    expect(guestCookie(res)).toBe(EXISTING);
  });
});

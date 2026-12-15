import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let claimsSub: string | null = "u1";
let profileRow: Record<string, unknown> | null = {
  id: "p1",
  role: "admin",
  is_active: true,
};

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
        maybeSingle: async () => ({ data: profileRow, error: null }),
      };
      return q;
    },
  }),
}));

const HEADER = "x-session-profile";

function forwardedHeaders(res: Response) {
  const override = (res.headers.get("x-middleware-override-headers") ?? "")
    .split(",")
    .map((h) => h.trim());
  return {
    override,
    value: res.headers.get(`x-middleware-request-${HEADER}`),
  };
}

describe("middleware session-profile header", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-secret");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    claimsSub = "u1";
    profileRow = { id: "p1", role: "admin", is_active: true };
  });

  it("forwards a signed profile on admin pages", async () => {
    const { middleware } = await import("@/middleware");
    const { verifySessionProfile } = await import("@/lib/auth/session-profile-header");

    const res = await middleware(new NextRequest("https://shop.test/admin/products"));
    const { override, value } = forwardedHeaders(res);

    expect(override).toContain(HEADER);
    await expect(verifySessionProfile(value, "u1")).resolves.toEqual({
      id: "p1",
      user_id: "u1",
      role: "admin",
      is_active: true,
    });
  });

  it("replaces a client-supplied header on admin pages", async () => {
    const { middleware } = await import("@/middleware");
    const res = await middleware(
      new NextRequest("https://shop.test/admin/products", {
        headers: { [HEADER]: "forged" },
      }),
    );
    expect(forwardedHeaders(res).value).not.toBe("forged");
  });

  it("strips a client-supplied header on public pages", async () => {
    const { middleware } = await import("@/middleware");
    const res = await middleware(
      new NextRequest("https://shop.test/products", {
        headers: { [HEADER]: "forged" },
      }),
    );
    const { override, value } = forwardedHeaders(res);
    expect(override).not.toContain(HEADER);
    expect(value).toBeNull();
  });

  it("redirects non-admins away from admin pages without a header", async () => {
    profileRow = { id: "p2", role: "user", is_active: true };
    const { middleware } = await import("@/middleware");
    const res = await middleware(new NextRequest("https://shop.test/admin/products"));
    expect(res.status).toBe(307);
    expect(forwardedHeaders(res).value).toBeNull();
  });

  it("sends signed-out visitors to login", async () => {
    claimsSub = null;
    const { middleware } = await import("@/middleware");
    const res = await middleware(new NextRequest("https://shop.test/admin/products"));
    expect(res.headers.get("location")).toContain("/auth/login");
  });

  it("sends a signed-in user back from an email-change link to their account page", async () => {
    profileRow = { id: "p2", role: "user", is_active: true };
    const { middleware } = await import("@/middleware");
    const res = await middleware(
      new NextRequest("https://shop.test/auth/login?reason=email_change"),
    );
    expect(res.headers.get("location")).toBe("https://shop.test/account");
  });

  it("sends a signed-in admin back from an email-change link to the admin account page", async () => {
    const { middleware } = await import("@/middleware");
    const res = await middleware(
      new NextRequest("https://shop.test/auth/login?reason=email_change"),
    );
    expect(res.headers.get("location")).toBe("https://shop.test/admin/account");
  });
});

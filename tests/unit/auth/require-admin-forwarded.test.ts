import { beforeEach, describe, expect, it, vi } from "vitest";

const headerGet = vi.fn();
const getClaims = vi.fn();
const getCurrentUserProfile = vi.fn();

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => headerGet(name) }),
  cookies: async () => ({ getAll: () => [] }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerComponentClient: async () => ({
    auth: { getClaims: () => getClaims() },
  }),
}));

vi.mock("@/services/profile.service", () => ({
  getCurrentUserProfile: (...args: unknown[]) => getCurrentUserProfile(...args),
}));

const admin = { id: "p1", user_id: "u1", role: "admin", is_active: true };

describe("requireAdmin with a forwarded profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-secret");
  });

  it("uses the signed header and skips the profile lookup", async () => {
    const { signSessionProfile } = await import("@/lib/auth/session-profile-header");
    headerGet.mockReturnValue(await signSessionProfile(admin));
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } } });

    const { requireAdmin } = await import("@/lib/auth/require-admin");
    await expect(requireAdmin()).resolves.toEqual(admin);
    expect(getCurrentUserProfile).not.toHaveBeenCalled();
  });

  it("falls back to the database when the header belongs to someone else", async () => {
    const { signSessionProfile } = await import("@/lib/auth/session-profile-header");
    headerGet.mockReturnValue(await signSessionProfile(admin));
    getClaims.mockResolvedValue({ data: { claims: { sub: "attacker" } } });
    getCurrentUserProfile.mockResolvedValue(null);

    const { requireAdmin } = await import("@/lib/auth/require-admin");
    await expect(requireAdmin()).rejects.toThrow("Unauthorized");
    expect(getCurrentUserProfile).toHaveBeenCalledOnce();
  });

  it("rejects a forwarded inactive admin", async () => {
    const { signSessionProfile } = await import("@/lib/auth/session-profile-header");
    headerGet.mockReturnValue(await signSessionProfile({ ...admin, is_active: false }));
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } } });

    const { requireAdmin } = await import("@/lib/auth/require-admin");
    await expect(requireAdmin()).rejects.toThrow("Unauthorized");
  });

  it("falls back to the database when there is no header", async () => {
    headerGet.mockReturnValue(null);
    getCurrentUserProfile.mockResolvedValue(admin);

    const { requireAdmin } = await import("@/lib/auth/require-admin");
    await expect(requireAdmin()).resolves.toEqual(admin);
    expect(getClaims).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const profile = {
  id: "profile-1",
  user_id: "user-1",
  role: "admin",
  is_active: true,
};

describe("session profile header", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-secret");
  });

  it("round-trips a signed profile for the same user", async () => {
    const { signSessionProfile, verifySessionProfile } = await import(
      "@/lib/auth/session-profile-header"
    );
    const value = await signSessionProfile(profile);
    expect(value).toBeTruthy();
    await expect(verifySessionProfile(value, "user-1")).resolves.toEqual(profile);
  });

  it("rejects a header bound to another user", async () => {
    const { signSessionProfile, verifySessionProfile } = await import(
      "@/lib/auth/session-profile-header"
    );
    const value = await signSessionProfile(profile);
    await expect(verifySessionProfile(value, "user-2")).resolves.toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const { signSessionProfile, verifySessionProfile } = await import(
      "@/lib/auth/session-profile-header"
    );
    const value = (await signSessionProfile({ ...profile, role: "user" }))!;
    const [, sig] = value.split(".");
    const forgedBody = Buffer.from(
      JSON.stringify({ ...profile, exp: 9999999999 }),
    )
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    await expect(
      verifySessionProfile(`${forgedBody}.${sig}`, "user-1"),
    ).resolves.toBeNull();
  });

  it("rejects an expired header", async () => {
    const { signSessionProfile, verifySessionProfile } = await import(
      "@/lib/auth/session-profile-header"
    );
    const value = await signSessionProfile(profile, 1000);
    await expect(verifySessionProfile(value, "user-1", 2000)).resolves.toBeNull();
  });

  it("rejects garbage and missing values", async () => {
    const { verifySessionProfile } = await import("@/lib/auth/session-profile-header");
    await expect(verifySessionProfile("nope", "user-1")).resolves.toBeNull();
    await expect(verifySessionProfile(null, "user-1")).resolves.toBeNull();
  });

  it("does nothing without a secret", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const { signSessionProfile } = await import("@/lib/auth/session-profile-header");
    await expect(signSessionProfile(profile)).resolves.toBeNull();
  });
});

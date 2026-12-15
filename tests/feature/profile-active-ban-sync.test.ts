import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminProfile } from "../helpers/mocks";

const requireAdmin = vi.fn();
const updateProfileById = vi.fn();
const createUserAndProfile = vi.fn();
const setAuthUserBlocked = vi.fn();

vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: (...args: unknown[]) => requireAdmin(...args),
}));

vi.mock("@/repositories/auth.repository", () => ({
  getCurrentAuthUserFromComponent: vi.fn(),
}));

vi.mock("@/repositories/profile.repository", () => ({
  getProfileByUserId: vi.fn(),
  getProfileByUserIdAdmin: vi.fn(),
  getAllProfilesForAdmin: vi.fn(),
  getProfileByIdAdmin: vi.fn(),
  listProfilesForAdmin: vi.fn(),
  listActiveProfilesExcludingUserIds: vi.fn(),
  updateProfileById: (...args: unknown[]) => updateProfileById(...args),
  createUserAndProfile: (...args: unknown[]) => createUserAndProfile(...args),
  updateAuthUserPassword: vi.fn(),
  setAuthUserBlocked: (...args: unknown[]) => setAuthUserBlocked(...args),
}));

vi.mock("@/repositories/cart.repository", () => ({
  getUserIdsWithActiveCarts: vi.fn(),
}));

const target = {
  id: "profile-2",
  user_id: "auth-2",
  full_name: "Target",
  role: "user",
  is_active: false,
  created_at: "2026-01-01T00:00:00Z",
};

describe("is_active <-> auth ban sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    requireAdmin.mockResolvedValue(adminProfile);
    setAuthUserBlocked.mockResolvedValue({ ok: true });
  });

  it("blocks sign-in when an admin deactivates a user", async () => {
    updateProfileById.mockResolvedValue({ ...target, is_active: false });
    const { updateProfileAdmin } = await import("@/services/profile.service");

    await updateProfileAdmin("profile-2", { is_active: false });

    expect(setAuthUserBlocked).toHaveBeenCalledWith("auth-2", true);
  });

  it("unblocks sign-in when an admin reactivates a user", async () => {
    updateProfileById.mockResolvedValue({ ...target, is_active: true });
    const { updateProfileAdmin } = await import("@/services/profile.service");

    await updateProfileAdmin("profile-2", { is_active: true });

    expect(setAuthUserBlocked).toHaveBeenCalledWith("auth-2", false);
  });

  it("does not touch auth when is_active is not part of the update", async () => {
    updateProfileById.mockResolvedValue(target);
    const { updateProfileAdmin } = await import("@/services/profile.service");

    await updateProfileAdmin("profile-2", { full_name: "New" });

    expect(setAuthUserBlocked).not.toHaveBeenCalled();
  });

  it("returns the saved profile plus a warning if the ban sync fails", async () => {
    updateProfileById.mockResolvedValue({ ...target, is_active: false });
    setAuthUserBlocked.mockResolvedValue({ ok: false, error: "boom" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { updateProfileAdmin } = await import("@/services/profile.service");

    const result = await updateProfileAdmin("profile-2", { is_active: false });
    expect(result?.profile).toMatchObject({ id: "profile-2" });
    expect(result?.warning).toMatch(/sign-in access could not be updated/);
    errorSpy.mockRestore();
  });

  it("does nothing when the caller is not an admin", async () => {
    requireAdmin.mockRejectedValue(new Error("Unauthorized"));
    const { updateProfileAdmin } = await import("@/services/profile.service");

    await expect(
      updateProfileAdmin("profile-2", { is_active: false }),
    ).resolves.toBeNull();
    expect(updateProfileById).not.toHaveBeenCalled();
    expect(setAuthUserBlocked).not.toHaveBeenCalled();
  });

  it("bans a user created as inactive", async () => {
    createUserAndProfile.mockResolvedValue({
      ok: true,
      user_id: "auth-3",
      profile: { ...target, id: "profile-3", user_id: "auth-3" },
    });
    const { createUserAdmin } = await import("@/services/profile.service");

    await createUserAdmin({
      email: "x@example.com",
      password: "password123",
      full_name: "X",
      role: "user",
      status: "inactive",
    });

    expect(setAuthUserBlocked).toHaveBeenCalledWith("auth-3", true);
  });

  it("does not ban a user created as active", async () => {
    createUserAndProfile.mockResolvedValue({
      ok: true,
      user_id: "auth-4",
      profile: { ...target, id: "profile-4", user_id: "auth-4", is_active: true },
    });
    const { createUserAdmin } = await import("@/services/profile.service");

    await createUserAdmin({
      email: "y@example.com",
      password: "password123",
      full_name: "Y",
      role: "user",
      status: "active",
    });

    expect(setAuthUserBlocked).not.toHaveBeenCalled();
  });
});

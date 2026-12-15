import { beforeEach, describe, expect, it, vi } from "vitest";

const signInWithPassword = vi.fn();
const updateEmail = vi.fn();

vi.mock("@/repositories/auth.client.repository", () => ({
  signInWithPassword: (...args: unknown[]) => signInWithPassword(...args),
  updateEmail: (...args: unknown[]) => updateEmail(...args),
  updatePassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  signOut: vi.fn(),
  signUp: vi.fn(),
  getOwnProfileAuth: vi.fn(),
}));

describe("changeEmailService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("re-auths then requests the email change with a callback redirect", async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: null });
    updateEmail.mockResolvedValue({ data: {}, error: null });
    const { changeEmailService } = await import("@/services/auth.service");

    const result = await changeEmailService({
      email: "Old@Example.com",
      newEmail: " New@Example.com ",
      currentPassword: "secret123",
      origin: "https://shop.test",
      nextPath: "/admin/account",
    });

    expect(result).toEqual({ success: true });
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "old@example.com",
      password: "secret123",
    });
    expect(updateEmail).toHaveBeenCalledWith(
      "new@example.com",
      "https://shop.test/auth/callback?next=%2Fadmin%2Faccount&flow=email_change",
    );
  });

  it("defaults the redirect to the account page", async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: null });
    updateEmail.mockResolvedValue({ data: {}, error: null });
    const { changeEmailService } = await import("@/services/auth.service");

    await changeEmailService({
      email: "old@example.com",
      newEmail: "new@example.com",
      currentPassword: "secret123",
      origin: "https://shop.test",
    });

    expect(updateEmail).toHaveBeenCalledWith(
      "new@example.com",
      "https://shop.test/auth/callback?next=%2Faccount&flow=email_change",
    );
  });

  it("rejects the same email without calling Supabase", async () => {
    const { changeEmailService } = await import("@/services/auth.service");

    const result = await changeEmailService({
      email: "same@example.com",
      newEmail: "SAME@example.com",
      currentPassword: "secret123",
      origin: "https://shop.test",
    });

    expect(result.success).toBe(false);
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(updateEmail).not.toHaveBeenCalled();
  });

  it("returns friendly error when current password is wrong", async () => {
    signInWithPassword.mockResolvedValue({
      data: {},
      error: { message: "Invalid login credentials" },
    });
    const { changeEmailService } = await import("@/services/auth.service");

    const result = await changeEmailService({
      email: "old@example.com",
      newEmail: "new@example.com",
      currentPassword: "wrong",
      origin: "https://shop.test",
    });

    expect(result).toEqual({
      success: false,
      error: "Current password is incorrect.",
    });
    expect(updateEmail).not.toHaveBeenCalled();
  });

  it("maps an already-registered email to a friendly error", async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: null });
    updateEmail.mockResolvedValue({
      data: {},
      error: {
        code: "email_exists",
        message: "A user with this email address has already been registered",
      },
    });
    const { changeEmailService } = await import("@/services/auth.service");

    const result = await changeEmailService({
      email: "old@example.com",
      newEmail: "taken@example.com",
      currentPassword: "secret123",
      origin: "https://shop.test",
    });

    expect(result).toEqual({
      success: false,
      error: "This email is already used by another account.",
    });
  });
});

describe("loginService banned accounts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("shows the inactive-account message when Supabase reports a ban", async () => {
    signInWithPassword.mockResolvedValue({
      data: {},
      error: { code: "user_banned", message: "User is banned" },
    });
    const { loginService } = await import("@/services/auth.service");

    const result = await loginService({
      email: "x@example.com",
      password: "password123",
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe(
      "Your account has been deactivated. Please contact support.",
    );
  });
});

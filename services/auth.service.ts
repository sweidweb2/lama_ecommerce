/**
 * Client-side authentication service.
 *
 * Auth operations must run in the browser so Supabase can set cookies.
 * All Supabase access is delegated to the auth repository.
 */

import {
  signInWithPassword as repoSignIn,
  signUp as repoSignUp,
  signOut as repoSignOut,
  getOwnProfileAuth as repoGetOwnProfileAuth,
  resetPasswordForEmail as repoResetPasswordForEmail,
  updatePassword as repoUpdatePassword,
  updateEmail as repoUpdateEmail,
} from "@/repositories/auth.client.repository";
import {
  changePasswordSchema,
  type ChangePasswordInput,
  type LoginInput,
  type SignupInput,
  type RequestPasswordResetInput,
} from "@/lib/validators/auth/auth";
import { ROUTES } from "@/lib/constants/routes";
import { EMAIL_CHANGE_FLOW } from "@/lib/auth/login-banner";
import type { ProfileRole } from "@/types/user";

const ACCOUNT_INACTIVE_ERROR =
  "Your account has been deactivated. Please contact support.";

export interface LoginResult {
  success: boolean;
  error?: string;
  user?: any;
  role?: ProfileRole | null;
}

export interface SignupResult {
  success: boolean;
  error?: string;
  user?: any;
  requiresEmailVerification: boolean;
}

/**
 * Sign in with email and password. Call from a client component.
 */
export async function loginService(
  credentials: LoginInput,
): Promise<LoginResult> {
  try {
    const { data, error } = await repoSignIn({
      email: credentials.email.trim().toLowerCase(),
      password: credentials.password,
    });

    if (error) {
      let errorMessage = error.message;
      if (error.message.includes("Invalid login credentials")) {
        errorMessage = "Invalid email or password. Please try again.";
      } else if (error.code === "user_banned") {
        // Inactive accounts are banned in Supabase Auth (see setAuthUserBlocked)
        errorMessage = ACCOUNT_INACTIVE_ERROR;
      } else if (error.message.includes("Email not confirmed")) {
        errorMessage = "Please verify your email address before signing in.";
      }
      return { success: false, error: errorMessage };
    }

    const userId = data.user?.id;
    if (!userId) {
      await repoSignOut();
      return { success: false, error: ACCOUNT_INACTIVE_ERROR };
    }

    const profileAuth = await repoGetOwnProfileAuth(userId);
    if (!profileAuth || !profileAuth.is_active) {
      await repoSignOut();
      return { success: false, error: ACCOUNT_INACTIVE_ERROR };
    }

    return { success: true, user: data.user, role: profileAuth.role };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

/**
 * Sign up a new user. Call from a client component.
 */
export async function signupService(
  data: SignupInput,
): Promise<SignupResult> {
  try {
    const { data: authData, error } = await repoSignUp({
      email: data.email.trim().toLowerCase(),
      password: data.password,
      options: {
        data: { full_name: data.name.trim() },
        emailRedirectTo: `${window.location.origin}${ROUTES.CALLBACK}`,
      },
    });

    if (error) {
      let errorMessage = error.message;
      if (error.message.includes("User already registered")) {
        errorMessage =
          "An account with this email already exists. Please sign in instead.";
      } else if (error.message.includes("Password")) {
        errorMessage =
          "Password does not meet requirements. Please choose a stronger password.";
      }
      return {
        success: false,
        error: errorMessage,
        requiresEmailVerification: false,
      };
    }

    const requiresEmailVerification = !!(
      authData.user && !authData.session
    );

    return {
      success: true,
      user: authData.user,
      requiresEmailVerification,
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
      requiresEmailVerification: false,
    };
  }
}

/**
 * Sign out the current user. Call from a client component.
 */
export async function logoutService(): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const { error } = await repoSignOut();
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

/**
 * Request a password-reset email. Call from a client component.
 * Always returns success on a completed request so emails are not enumerable.
 */
export async function requestPasswordResetService(
  data: RequestPasswordResetInput,
): Promise<{ success: boolean; error?: string }> {
  try {
    const email = data.email.trim().toLowerCase();
    const redirectTo = `${window.location.origin}${ROUTES.CALLBACK}?next=${encodeURIComponent(ROUTES.RESET_PASSWORD_CONFIRM)}`;
    const { error } = await repoResetPasswordForEmail(email, redirectTo);

    if (error) {
      return {
        success: false,
        error: "Unable to send reset email. Please try again.",
      };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

const CURRENT_PASSWORD_INCORRECT = "Current password is incorrect.";

/**
 * Confirm the signed-in user's current password before a sensitive change
 * (password or login email). Returns true when the password is correct.
 */
async function verifyCurrentPassword(
  email: string,
  password: string,
): Promise<boolean> {
  const { error } = await repoSignIn({
    email: email.trim().toLowerCase(),
    password,
  });
  return !error;
}

/**
 * Change password for a signed-in user. Re-auth with current password first.
 * Call from a client component (browser session required).
 */
export async function changePasswordService(input: {
  email: string;
  currentPassword: string;
  newPassword: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!(await verifyCurrentPassword(input.email, input.currentPassword))) {
      return { success: false, error: CURRENT_PASSWORD_INCORRECT };
    }

    const { error: updateError } = await repoUpdatePassword(input.newPassword);
    if (updateError) {
      return {
        success: false,
        error: updateError.message ?? "Password update failed. Please try again.",
      };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

/**
 * Request a login-email change for a signed-in user.
 * Re-auths with the current password, then asks Supabase to send a
 * confirmation link. The email only changes after the link is confirmed
 * (with "Secure email change" on, both old and new addresses must confirm).
 * Call from a client component (browser session required).
 */
export async function changeEmailService(input: {
  email: string;
  newEmail: string;
  currentPassword: string;
  /** Site origin for the confirmation link, e.g. window.location.origin */
  origin: string;
  /** Page to land on after confirming (defaults to the account page) */
  nextPath?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const email = input.email.trim().toLowerCase();
    const newEmail = input.newEmail.trim().toLowerCase();

    if (newEmail === email) {
      return {
        success: false,
        error: "The new email is the same as your current email.",
      };
    }

    if (!(await verifyCurrentPassword(email, input.currentPassword))) {
      return { success: false, error: CURRENT_PASSWORD_INCORRECT };
    }

    const next = input.nextPath ?? ROUTES.ACCOUNT;
    // flow=email_change lets the callback explain a link opened in another
    // browser (the change still happens; only the sign-in there fails).
    const redirectTo = `${input.origin}${ROUTES.CALLBACK}?next=${encodeURIComponent(next)}&flow=${EMAIL_CHANGE_FLOW}`;
    const { error: updateError } = await repoUpdateEmail(newEmail, redirectTo);

    if (updateError) {
      if (updateError.code === "email_exists") {
        return {
          success: false,
          error: "This email is already used by another account.",
        };
      }
      return {
        success: false,
        error: updateError.message || "Email update failed. Please try again.",
      };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

/**
 * Set a new password from a recovery session (forgot-password confirm).
 * Call from a client component; user must already have a recovery session.
 */
export async function confirmPasswordResetService(
  data: ChangePasswordInput,
): Promise<{ success: boolean; error?: string }> {
  try {
    const parsed = changePasswordSchema.safeParse(data);
    if (!parsed.success) {
      const first =
        Object.values(parsed.error.flatten().fieldErrors)
          .flat()
          .find(Boolean) ?? "Invalid password data";
      return { success: false, error: String(first) };
    }

    const { error } = await repoUpdatePassword(parsed.data.newPassword);
    if (error) {
      return {
        success: false,
        error: error.message ?? "Please try again.",
      };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

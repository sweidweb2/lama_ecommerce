/** Marker on email-change confirmation links (see changeEmailService). */
export const EMAIL_CHANGE_FLOW = "email_change";

/**
 * Map login URL query params to a user-facing banner message.
 */
export function getLoginAuthBannerMessage(params: {
  reason?: string | null;
  error?: string | null;
}): string | null {
  if (params.reason === "inactive") {
    return "Your account is inactive. Please contact support for help.";
  }
  if (params.reason === EMAIL_CHANGE_FLOW) {
    return "Your email change link was opened. Sign in with your new email address. If you were asked to confirm from your other inbox too, open that link as well.";
  }
  if (params.reason === "idle") {
    return "Your session expired due to inactivity. Please sign in again.";
  }
  if (params.error === "auth_callback_error") {
    return "Sign-in link failed or expired. Please try signing in again.";
  }
  return null;
}

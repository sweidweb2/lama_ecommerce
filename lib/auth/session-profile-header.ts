/**
 * Signed hand-off of the session profile from middleware to the page.
 *
 * Middleware already loads the caller's role + is_active on admin routes.
 * Instead of every admin page/action loading them again, middleware puts
 * them in a request header that only the server can produce:
 *
 * - Middleware always strips any incoming copy of the header.
 * - The value is HMAC-signed with a server-only secret, bound to the
 *   auth user id, and expires after a short time.
 * - Readers must verify it against the user id from the verified JWT.
 *
 * Uses Web Crypto so it works in both the edge and Node runtimes.
 */

export const SESSION_PROFILE_HEADER = "x-session-profile";

/** How long a signed header stays valid (it only lives for one request). */
const MAX_AGE_SECONDS = 60;

export type SessionProfile = {
  /** profiles.id */
  id: string;
  /** auth user id (profiles.user_id) */
  user_id: string;
  role: string;
  is_active: boolean;
};

type SignedPayload = SessionProfile & { exp: number };

const encoder = new TextEncoder();
let keyPromise: Promise<CryptoKey | null> | null = null;

function getKey(): Promise<CryptoKey | null> {
  if (!keyPromise) {
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    keyPromise = secret
      ? crypto.subtle.importKey(
          "raw",
          encoder.encode(`session-profile-header:${secret}`),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign", "verify"],
        )
      : Promise.resolve(null);
  }
  return keyPromise;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Returns a signed header value, or null when no secret is configured. */
export async function signSessionProfile(
  profile: SessionProfile,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<string | null> {
  const key = await getKey();
  if (!key) return null;

  const payload: SignedPayload = { ...profile, exp: nowSeconds + MAX_AGE_SECONDS };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(body)),
  );
  return `${body}.${toBase64Url(signature)}`;
}

/**
 * Verify a header value. Returns the profile only if the signature is valid,
 * it has not expired, and it belongs to `expectedUserId`.
 */
export async function verifySessionProfile(
  value: string | null | undefined,
  expectedUserId: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<SessionProfile | null> {
  if (!value || !expectedUserId) return null;
  const key = await getKey();
  if (!key) return null;

  const [body, signature] = value.split(".");
  if (!body || !signature) return null;

  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(signature) as BufferSource,
      encoder.encode(body),
    );
    if (!valid) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(fromBase64Url(body)),
    ) as SignedPayload;
    if (payload.exp < nowSeconds) return null;
    if (payload.user_id !== expectedUserId) return null;

    return {
      id: payload.id,
      user_id: payload.user_id,
      role: payload.role,
      is_active: payload.is_active,
    };
  } catch {
    return null;
  }
}

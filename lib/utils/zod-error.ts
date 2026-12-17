import { ZodError } from "zod";

/**
 * First user-facing message from a Zod validation error, or null when the
 * error is not a ZodError. (Zod v4 exposes problems as `issues`; the old
 * `errors` alias no longer exists.)
 */
export function firstZodIssueMessage(error: unknown): string | null {
  if (!(error instanceof ZodError)) return null;
  return error.issues[0]?.message ?? null;
}

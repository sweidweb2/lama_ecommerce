/**
 * Write one structured audit line to the server logs (Vercel log drains,
 * etc.). Use for sensitive admin actions such as full data exports.
 */
export function auditLog(
  event: string,
  details: Record<string, string | number | boolean | null | undefined>,
): void {
  console.info(
    JSON.stringify({ audit: event, ...details, at: new Date().toISOString() }),
  );
}

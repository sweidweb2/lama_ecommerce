/**
 * Outcome of an operation that either succeeds or fails with a message.
 * `Result` carries no data; `DataResult<T>` carries a value on success.
 */
export type Result = { ok: true } | { ok: false; error: string };

export type DataResult<T> = { ok: true; data: T } | { ok: false; error: string };

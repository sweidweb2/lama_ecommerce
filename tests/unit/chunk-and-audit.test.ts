import { describe, expect, it, vi } from "vitest";
import { chunkString } from "@/lib/utils/chunk-string";
import { auditLog } from "@/lib/audit/log";

describe("chunkString", () => {
  it("splits into fixed-size slices and keeps the remainder", () => {
    expect([...chunkString("abcdefg", 3)]).toEqual(["abc", "def", "g"]);
  });

  it("yields nothing for an empty string", () => {
    expect([...chunkString("", 3)]).toEqual([]);
  });

  it("rejects a non-positive size", () => {
    expect(() => [...chunkString("abc", 0)]).toThrow();
  });
});

describe("auditLog", () => {
  it("writes one JSON line with the event, details and a timestamp", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    auditLog("database_export", { format: "sql", userId: "u1" });
    const line = JSON.parse(String(spy.mock.calls[0][0]));
    expect(line).toMatchObject({ audit: "database_export", format: "sql", userId: "u1" });
    expect(typeof line.at).toBe("string");
    spy.mockRestore();
  });
});

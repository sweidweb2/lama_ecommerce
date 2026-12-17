import { describe, expect, it } from "vitest";
import { z } from "zod";
import { firstZodIssueMessage } from "@/lib/utils/zod-error";

describe("firstZodIssueMessage", () => {
  it("returns the first issue message of a ZodError", () => {
    const result = z.object({ rating: z.number().min(1, "Pick a rating") }).safeParse({ rating: 0 });
    expect(result.success).toBe(false);
    expect(firstZodIssueMessage(result.error)).toBe("Pick a rating");
  });

  it("returns null for other errors", () => {
    expect(firstZodIssueMessage(new Error("x"))).toBeNull();
    expect(firstZodIssueMessage(null)).toBeNull();
  });
});

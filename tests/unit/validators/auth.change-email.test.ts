import { describe, expect, it } from "vitest";
import { accountChangeEmailSchema } from "@/lib/validators/auth/auth";

describe("accountChangeEmailSchema", () => {
  it("accepts a valid email and password", () => {
    const r = accountChangeEmailSchema.safeParse({
      newEmail: "new@example.com",
      currentPassword: "x",
    });
    expect(r.success).toBe(true);
  });

  it("rejects an invalid email", () => {
    const r = accountChangeEmailSchema.safeParse({
      newEmail: "not-an-email",
      currentPassword: "x",
    });
    expect(r.success).toBe(false);
  });

  it("requires the current password", () => {
    const r = accountChangeEmailSchema.safeParse({
      newEmail: "new@example.com",
      currentPassword: "",
    });
    expect(r.success).toBe(false);
  });
});

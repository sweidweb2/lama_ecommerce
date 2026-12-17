import { beforeEach, describe, expect, it, vi } from "vitest";

type Call = { method: string; args: unknown[] };
const calls: Call[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerComponentClient: async () => ({
    from: () => {
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "order", "limit", "ilike"]) {
        builder[method] = (...args: unknown[]) => {
          calls.push({ method, args });
          return builder;
        };
      }
      builder.then = (resolve: (v: unknown) => void) =>
        resolve({ data: [{ id: "p1", name: "Bag" }], error: null });
      return builder;
    },
  }),
  createSupabaseServerActionClient: async () => ({}),
}));

const listProfilesForAdmin = vi.fn();
vi.mock("@/repositories/profile.repository", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listProfilesForAdmin: (...args: unknown[]) => listProfilesForAdmin(...args),
}));

vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: vi.fn(async () => ({ id: "a", user_id: "u", role: "admin", is_active: true })),
}));

describe("admin searchable dropdown look-ups", () => {
  beforeEach(() => {
    calls.length = 0;
    listProfilesForAdmin.mockReset();
    vi.resetModules();
  });

  it("product search filters by name and caps results at 20", async () => {
    const { searchAdminProductOptionsAction } = await import("@/actions/admin_lookup");
    await expect(searchAdminProductOptionsAction("  bag ")).resolves.toEqual([
      { id: "p1", name: "Bag" },
    ]);
    expect(calls.find((c) => c.method === "limit")?.args).toEqual([20]);
    expect(calls.find((c) => c.method === "ilike")?.args).toEqual(["name", "%bag%"]);
  });

  it("empty product search lists the first 20 without a name filter", async () => {
    const { searchAdminProductOptionsAction } = await import("@/actions/admin_lookup");
    await searchAdminProductOptionsAction("");
    expect(calls.some((c) => c.method === "ilike")).toBe(false);
  });

  it("user search returns auth user ids with name, then email", async () => {
    listProfilesForAdmin.mockResolvedValue({
      items: [
        { id: "p1", user_id: "u1", full_name: "Sam", email: "s@x.test" },
        { id: "p2", user_id: "u2", full_name: null, email: "e@x.test" },
        { id: "p3", user_id: null, full_name: "No auth", email: null },
      ],
      total: 3,
    });
    const { searchAdminUserOptionsAction } = await import("@/actions/admin_lookup");
    await expect(searchAdminUserOptionsAction("s")).resolves.toEqual([
      { id: "u1", name: "Sam" },
      { id: "u2", name: "e@x.test" },
    ]);
    expect(listProfilesForAdmin).toHaveBeenCalledWith({ page: 1, pageSize: 20, query: "s" });
  });
});

import { describe, expect, it } from "vitest"
import { COLOR_NAMES, findColorNameByHex, searchColorNames } from "@/lib/colors/color-names"

describe("color-names library", () => {
  it("is large, unique by name and uses #RRGGBB", () => {
    expect(COLOR_NAMES.length).toBeGreaterThan(300)
    const names = new Set(COLOR_NAMES.map((c) => c.name.toLowerCase()))
    expect(names.size).toBe(COLOR_NAMES.length)
    for (const c of COLOR_NAMES) expect(c.hex).toMatch(/^#[0-9A-F]{6}$/)
  })

  it("ranks exact and prefix matches first", () => {
    expect(searchColorNames("navy")[0].name).toBe("Navy")
    const sage = searchColorNames("sag").map((c) => c.name)
    expect(sage.slice(0, 2)).toEqual(["Sage", "Sage Green"])
  })

  it("matches words inside names and ignores spaces", () => {
    expect(searchColorNames("blue").map((c) => c.name)).toContain("Navy Blue")
    expect(searchColorNames("navyblue")[0].name).toBe("Navy Blue")
    expect(searchColorNames("zzzz")).toEqual([])
  })

  it("finds a name by hex", () => {
    expect(findColorNameByHex("#800020")).toBe("Burgundy")
    expect(findColorNameByHex("#123457")).toBeNull()
  })
})

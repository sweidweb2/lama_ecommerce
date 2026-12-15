import { describe, expect, it } from "vitest";
import {
  COLOR_DICTIONARY,
  COLOR_FAMILIES,
} from "@/lib/colors/color-dictionary";
import {
  colorNameToHex,
  getColorDisplayName,
  isLightColor,
  matchColor,
  normalizeHex,
} from "@/lib/colors/color-match";
import { COLOR_PALETTE, getColorSwatch } from "@/lib/constants/color-palette";

const familyOf = (hex: string) => matchColor(hex)?.family;

describe("color dictionary data", () => {
  it("has valid, unique names, families and anchors", () => {
    const names = new Set<string>();
    const anchors = new Map<string, string>();
    for (const entry of COLOR_DICTIONARY) {
      expect(names.has(entry.name), `duplicate name ${entry.name}`).toBe(false);
      names.add(entry.name);
      expect(COLOR_FAMILIES).toContain(entry.family);
      expect(entry.anchors.length).toBeGreaterThan(0);
      for (const anchor of entry.anchors) {
        expect(anchor).toMatch(/^#[0-9A-F]{6}$/);
        expect(
          anchors.has(anchor),
          `${anchor} is in both ${anchors.get(anchor)} and ${entry.name}`,
        ).toBe(false);
        anchors.set(anchor, entry.name);
      }
    }
  });

  it("names every admin palette color exactly, with the palette's name", () => {
    for (const { name, hex } of COLOR_PALETTE) {
      const match = matchColor(hex)!;
      expect(match.distance, `${name} ${hex}`).toBeLessThan(1e-9);
      // Palette "Navy" / "Sky" read as "Navy Blue" / "Sky Blue" on the storefront.
      expect(match.name.startsWith(name), `${name} -> ${match.name}`).toBe(true);
    }
  });
});

describe("matchColor: family detection for shades not in the dictionary", () => {
  it.each([
    ["#1E90FF"], ["#87CEFA"], ["#00008B"], ["#191970"], ["#6495ED"],
    ["#B0C4DE"], ["#0047AB"], ["#002366"], ["#89CFF0"], ["#20B2AA"],
  ])("%s is a blue", (hex) => {
    expect(familyOf(hex)).toBe("Blue");
  });

  it.each([["#B22222"], ["#A52A2A"], ["#C41E3A"], ["#FF6347"], ["#9B111E"]])(
    "%s is a red",
    (hex) => expect(familyOf(hex)).toBe("Red"),
  );

  it.each([["#2E8B57"], ["#3CB371"], ["#90EE90"], ["#355E3B"], ["#9ACD32"], ["#4F7942"]])(
    "%s is a green",
    (hex) => expect(familyOf(hex)).toBe("Green"),
  );

  it.each([["#9370DB"], ["#663399"], ["#DA70D6"], ["#E0B0FF"], ["#3D1C4E"]])(
    "%s is a purple",
    (hex) => expect(familyOf(hex)).toBe("Purple"),
  );

  it.each([["#FFB6C1"], ["#DB7093"], ["#F8C8DC"], ["#FF5FA2"]])("%s is a pink", (hex) =>
    expect(familyOf(hex)).toBe("Pink"),
  );

  it.each([["#FF4500"], ["#FF7F00"], ["#E9692C"]])("%s is an orange", (hex) =>
    expect(familyOf(hex)).toBe("Orange"),
  );

  it.each([["#FFFF66"], ["#F0E68C"], ["#FFD43B"]])("%s is a yellow", (hex) =>
    expect(familyOf(hex)).toBe("Yellow"),
  );

  it.each([["#8B5A2B"], ["#DEB887"], ["#6F4E37"]])("%s is a brown", (hex) =>
    expect(familyOf(hex)).toBe("Brown"),
  );

  it("grays, black and white stay neutral", () => {
    for (const hex of ["#000000", "#101010", "#404040", "#777777", "#BEBEBE", "#F0F0F0", "#FFFFFF", "#808A87"]) {
      expect(familyOf(hex), hex).toBe("Neutral");
    }
    expect(matchColor("#000000")!.name).toBe("Black");
    expect(matchColor("#FFFFFF")!.name).toBe("White");
    expect(matchColor("#7A7A7A")!.name).toBe("Gray");
  });

  it("gives specific names within a family", () => {
    expect(matchColor("#0B1F4F")!.name).toBe("Navy Blue");
    expect(matchColor("#8FD3F5")!.name).toBe("Sky Blue");
    expect(matchColor("#7A0A0A")!.name).toBe("Maroon");
  });

  it("treats a lighter and a darker shade of the same blue as blue", () => {
    const shades = ["#BBD4FB", "#3B82F6", "#1B3E7A"];
    expect(shades.map(familyOf)).toEqual(["Blue", "Blue", "Blue"]);
  });
});

describe("normalizeHex", () => {
  it("accepts common HEX forms", () => {
    expect(normalizeHex("#abc")).toBe("#AABBCC");
    expect(normalizeHex("abc")).toBe("#AABBCC");
    expect(normalizeHex(" #1e3a8a ")).toBe("#1E3A8A");
    expect(normalizeHex("#1E3A8AFF")).toBe("#1E3A8A");
  });

  it("rejects anything else", () => {
    expect(normalizeHex("Red")).toBeNull();
    expect(normalizeHex("#12")).toBeNull();
    expect(normalizeHex("#GGGGGG")).toBeNull();
    expect(matchColor("blue")).toBeNull();
  });
});

describe("display helpers", () => {
  it("names HEX values and keeps legacy text names as stored", () => {
    expect(getColorDisplayName("#1E3A8A")).toBe("Navy Blue");
    expect(getColorDisplayName("#1e3a8a")).toBe("Navy Blue");
    expect(getColorDisplayName("Red")).toBe("Red");
    expect(getColorDisplayName("  Tan ")).toBe("Tan");
  });

  it("does not change the stored HEX used for the swatch", () => {
    expect(getColorSwatch("#1E3A8A")).toBe("#1E3A8A");
    expect(matchColor("#1e3a8a")!.hex).toBe("#1E3A8A");
  });

  it("finds a swatch for legacy names, including aliases", () => {
    expect(getColorSwatch("Tan")).toBe("#D2B48C");
    expect(colorNameToHex("Grey")).toBe(colorNameToHex("Gray"));
    expect(colorNameToHex("unknown")).toBeNull();
    expect(getColorSwatch("unknown")).toBe("#6B7280");
  });

  it("detects light colors for the selection mark", () => {
    expect(isLightColor("#FFFFFF")).toBe(true);
    expect(isLightColor("#F5F5DC")).toBe(true);
    expect(isLightColor("#000000")).toBe(false);
    expect(isLightColor("#1E3A8A")).toBe(false);
    expect(isLightColor("not-a-color")).toBe(false);
  });

  it("is fast enough to call while rendering (cached, small dictionary)", () => {
    const start = performance.now();
    for (let i = 0; i < 5000; i++) {
      matchColor(`#${((i * 2654435761) >>> 8).toString(16).padStart(6, "0").slice(0, 6)}`);
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

import { describe, expect, it } from "vitest";
import { csvCell, csvRow } from "@/lib/utils/csv";

describe("csvCell", () => {
  it("quotes and doubles inner quotes", () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it("flattens newlines", () => {
    expect(csvCell("a\nb\r\nc")).toBe('"a b c"');
  });

  it("neutralises spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://evil\")")).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(csvCell("+1 555")).toBe("\"'+1 555\"");
    expect(csvCell("-2")).toBe("\"'-2\"");
    expect(csvCell("@SUM(A1)")).toBe("\"'@SUM(A1)\"");
  });

  it("leaves normal values alone", () => {
    expect(csvCell("user@example.com")).toBe('"user@example.com"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
  });

  it("csvRow joins cells", () => {
    expect(csvRow(["a", "=b", null])).toBe('"a","\'=b",""');
  });
});

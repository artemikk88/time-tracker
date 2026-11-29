import { describe, expect, it } from "vitest";
import { XS, buildXlsx, colName } from "@/lib/xlsx";

describe("colName", () => {
  it("буквы столбцов как в Excel", () => {
    expect(colName(0)).toBe("A");
    expect(colName(25)).toBe("Z");
    expect(colName(26)).toBe("AA");
    expect(colName(27)).toBe("AB");
    expect(colName(51)).toBe("AZ");
    expect(colName(52)).toBe("BA");
  });
});

describe("buildXlsx", () => {
  const file = buildXlsx([
    {
      name: "Табель",
      widths: [20, 8],
      rows: [[{ v: "Имя & <тест>", s: XS.header }, { v: 8.5, s: XS.hours }], [], ["просто текст", null]],
      freeze: { rows: 1, cols: 1 },
    },
    { name: "Дни", widths: [10], rows: [[{ v: "x" }]] },
  ]);

  it("это zip-контейнер с нужными частями книги", () => {
    expect([file[0], file[1]]).toEqual([0x50, 0x4b]); // «PK»
    const text = file.toString("latin1");
    for (const part of [
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
    ]) {
      expect(text.includes(part)).toBe(true);
    }
  });

  it("лишних листов нет", () => {
    expect(file.toString("latin1").includes("sheet3.xml")).toBe(false);
  });
});

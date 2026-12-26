import { describe, expect, it } from "vitest";

import { createLine, evaluateSheet, normalizeTyped, parseLines, type Notation, type SheetLine } from "../extension/src/sheet";

const options = { locale: "en-US", maxDigits: 6, notation: "decimal", system: "metric" } as const;
const sheet = (...expressions: string[]) => expressions.map((expression, index) => createLine(index + 1, expression));
const answers = (lines: SheetLine[]) => evaluateSheet(lines, options).map(({ answer }) => answer && `${answer.prefix}${answer.value} ${answer.unitLabel}`.trim());

describe("拡張機能の複数行シート", () => {
  it("上の行の答えと定数を使い、単位を自動で選ぶ", () => {
    expect(answers(sheet("R = 4.7kΩ", "12V / R", "#2 × 10kΩ"))).toEqual(["", "= 2.55319 mA", "= 25.5319 V"]);
  });

  it("定数を定義し直した行より上は、元の値のまま", () => {
    expect(answers(sheet("R = 1kΩ", "12V / R", "R = 2kΩ", "12V / R"))).toEqual(["", "= 12 mA", "", "= 6 mA"]);
  });

  it("値だけの行にも、換算できるように単位付きの答えを出す", () => {
    expect(answers(sheet("100km/h", "25°C", "5", "R = 5cm"))).toEqual(["= 100 km/h", "= 25 °C", "", ""]);
    expect(answers([{ ...createLine(1, "90km/h"), unit: "m/s" }])).toEqual(["= 25 m/s"]);
  });

  it("定数の定義に上の行の答えを使える", () => {
    expect(answers(sheet("1kΩ × 1mA", "E = #1 × 2", "E + 1V"))).toEqual(["= 1 V", "= 2 V", "= 3 V"]);
  });

  it("下の行・自分自身・消えた行は参照できない", () => {
    const lines = sheet("#2 + 1", "#2", "5cm", "#3 × 2");
    expect(answers(lines).slice(0, 2)).toEqual([null, null]);
    expect(answers(lines.filter((line) => line.number !== 3)).at(-1)).toBeNull();
  });

  it("定義が計算できなくなったら、さらに上の古い値を使わない", () => {
    expect(answers(sheet("R = 1kΩ", "R = 1kΩ + 1m", "12V / R"))).toEqual(["", null, null]);
  });

  it("次元の合わない足し算は理由を返し、無関係な行には影響しない", () => {
    const [failed, next] = evaluateSheet(sheet("3m + 2kg", "1kΩ × 1mA"), options);
    expect(failed.error).toMatchObject({ code: "dimensionMismatchAddSubtract" });
    expect(next.answer).toMatchObject({ value: "1", unitLabel: "V" });
  });

  it("時間の答えだけ、h・m・s に分けた併記を付ける", () => {
    const breakdowns = (lines: SheetLine[]) => evaluateSheet(lines, options).map(({ answer }) => answer?.timeBreakdown);
    expect(breakdowns([{ ...createLine(1, "10^7/100Hz"), unit: "h" }])).toEqual(["27 h 46 m 40 s"]);
    expect(breakdowns(sheet("1h + 30min", "10^7/100Hz", "2 × 1h", "5cm + 1mm"))).toEqual(["1 h 30 m", null, null, null]);
  });

  it("読み方の切り替えは全部の行に効き、その形で出せない行は小数のまま", () => {
    const read = (notation: Notation, ...expressions: string[]) => evaluateSheet(sheet(...expressions), { ...options, notation }).map(({ answer }) => answer && `${answer.prefix}${answer.text}`);
    expect(read("exact", "1/3", "2 × π × 50", "√8", "5cm + 1mm", "5")).toEqual(["= 1/3", "= 100π", "= 2√2", "= 5.1 cm", ""]);
    expect(read("significant", "12V / 4.7kΩ", "1/3")).toEqual(["≈ 2.6 mA", "= 0.333333"]);
    expect(read("scientific", "3×10^8m/s × 2s")).toEqual(["= 6×10⁸ m"]);
    expect(evaluateSheet([{ ...createLine(1, "10^7/100Hz"), unit: "h" }], { ...options, notation: "scientific" })[0].answer).toMatchObject({ prefix: "", value: "≈ 2.78×10", exponent: 1 });
    const third = (maxDigits: number) => evaluateSheet(sheet("1/3"), { ...options, maxDigits, notation: "scientific" })[0].answer?.text;
    expect([third(4), third(6), third(0)]).toEqual(["3.333×10⁻¹", "3.33333×10⁻¹", "3.333333333333333×10⁻¹"]);
    expect(read("HEX", "255", "12V / 4.7kΩ")).toEqual(["= 0xFF", "= 2.55319 mA"]);
    expect(evaluateSheet(sheet("1/3", "255"), options).map(({ answer }) => answer?.offers.includes("exact"))).toEqual([true, false]);
  });

  it("選んだ表示単位を使い、次元が合わなくなったら自動に戻す", () => {
    expect(answers([{ ...createLine(1, "12V / 4.7kΩ"), unit: "µA" }])).toEqual(["= 2553.19 µA"]);
    expect(answers([{ ...createLine(1, "1kΩ × 1mA"), unit: "µA" }])).toEqual(["= 1 V"]);
  });
});

describe("打った文字の表記", () => {
  it("ohm と全角を直し、定数名には触らない", () => {
    expect(normalizeTyped("R = 4.7kohm", "en-US")).toBe("R = 4.7kΩ");
    expect(normalizeTyped("1Mohm + 2 Ohm", "en-US")).toBe("1MΩ + 2 Ω");
    expect(normalizeTyped("５ｃｍ", "en-US")).toBe("5cm");
    expect(normalizeTyped("ohm1 + kohm", "en-US")).toBe("ohm1 + kohm");
  });

  it("小数点が , の言語だけ、数字の間の , を . に直す", () => {
    expect(normalizeTyped("2,5m × 1,25", "de-DE")).toBe("2.5m × 1.25");
    expect(normalizeTyped("atan2(1,2)", "de-DE")).toBe("atan2(1,2)");
    expect(normalizeTyped("1,234m", "en-US")).toBe("1,234m");
  });
});

describe("保存データの読み戻し", () => {
  it("往復しても変わらない", () => {
    const lines = [{ ...createLine(2, "5cm"), unit: "mm" }, createLine(5, "#2 × 2")];
    expect(parseLines(JSON.parse(JSON.stringify(lines)))).toEqual(lines);
  });

  it("壊れた行を捨て、番号は上から増える形に直す", () => {
    expect(parseLines([null, { expression: 1 }, { expression: "1", number: 3 }, { expression: "2", number: 3 }]).map(({ expression, number }) => [expression, number])).toEqual([["1", 3], ["2", 4]]);
  });

  it("何も無ければ空の1行", () => {
    expect(parseLines(undefined)).toMatchObject([{ number: 1, expression: "", unit: "" }]);
  });
});

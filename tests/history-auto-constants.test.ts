import { describe, expect, it } from "vitest";

import { evaluateCalculatorInput } from "../lib/calculator-input";
import type { SavedCalculation } from "../lib/calculator-store";
import { historyToAutoConstants, nextLineNumber, withLineNumbers } from "../lib/history-auto-constants";
import { inferSignificantDigits } from "../lib/significant-figures";
import { analyzeExpression } from "../lib/unit-input";
import { evaluateExpression } from "../lib/units";

const length = (id: string, siValue: number, lineNumber?: number): SavedCalculation => ({
  id, expression: `${siValue}m`, resultText: `${siValue} m`, quantity: { siValue, dimension: [1, 0, 0, 0, 0, 0, 0] }, targetUnit: "m", createdAt: "", ...(lineNumber ? { lineNumber } : {}),
});
const numbers = (history: SavedCalculation[]) => history.map((entry) => entry.lineNumber);

describe("過去の行の番号", () => {
  it("番号の無い保存データには古い順に振る", () => {
    expect(numbers(withLineNumbers([length("new", 5), length("old", 0.3)]))).toEqual([2, 1]);
  });
  it("付いている番号は、古い行が消えても変えない", () => {
    const history = withLineNumbers([length("d", 4), length("c", 3, 7), length("b", 2, 6)]);
    expect(numbers(history)).toEqual([8, 7, 6]);
    expect(nextLineNumber(history)).toBe(9);
    expect(nextLineNumber([])).toBe(1);
  });
  it("壊れた番号・重複した番号は振り直す", () => {
    expect(numbers(withLineNumbers([length("c", 3, 2), length("b", 2, 2), length("a", 1, -1)]))).toEqual([3, 2, 1]);
  });
});

describe("#1 で過去の行を参照する", () => {
  const history = [length("new", 5), length("old", 0.3)];
  const references = historyToAutoConstants(history);
  it("式の中で値として使える", () => {
    expect(evaluateExpression("#1 + #2", references).siValue).toBeCloseTo(5.3);
    expect(evaluateExpression("2 × #2", references).siValue).toBeCloseTo(10);
    expect(evaluateExpression("#2^2", references).dimension[0]).toBe(2);
  });
  it("新しい計算を足しても同じ行を指す", () => {
    const later = historyToAutoConstants([length("newest", 100), ...withLineNumbers(history)]);
    expect(evaluateExpression("#1", later).siValue).toBeCloseTo(0.3);
  });
  it("無い行はエラーになる", () => {
    expect(() => evaluateExpression("#9 + 1m", references)).toThrow("#9");
    expect(analyzeExpression("#9", ["#1"]).segments[0].kind).toBe("unknown-identifier");
  });
  it("定数の名前には使えない", () => {
    expect(() => evaluateCalculatorInput("#1 = 5cm", references)).toThrow();
  });
  it("1つの名前として読み、番号を有効数字に数えない", () => {
    expect(analyzeExpression("#12×2cm", ["#12"]).segments.map((segment) => `${segment.text}:${segment.kind}`)).toEqual(["#12:identifier", "×:operator", "2:number", "cm:unit"]);
    expect(inferSignificantDigits("#1 × 4.70")).toBe(3);
  });
});

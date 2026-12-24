import { describe, expect, it } from "vitest";

import { buildTapeLines, definedSymbolOf, startsNewExpression, stepRecall, TAPE_LINE_LIMIT } from "@/lib/calculation-tape";
import type { SavedCalculation } from "@/lib/calculator-store";

const entry = (expression: string, resultText: string): SavedCalculation => ({
  id: expression, expression, resultText, targetUnit: "", createdAt: "",
  quantity: { siValue: 0, dimension: [0, 0, 0, 0, 0, 0, 0] } as SavedCalculation["quantity"],
});
// 保存データは新しい順。
const history = [entry("12V / R", "2.55 mA"), entry("R = 4.7kΩ", "4.7 kΩ"), entry("5 × 3", "15")];

describe("buildTapeLines", () => {
  it("lists calculations oldest first with their line number", () => {
    expect(buildTapeLines(history).map((line) => [line.lineNumber, line.body])).toEqual([[1, "5 × 3"], [2, "4.7kΩ"], [3, "12V / R"]]);
  });

  it("keeps the newest lines when there are too many, and the line being edited", () => {
    const many = Array.from({ length: TAPE_LINE_LIMIT + 5 }, (_, index) => entry(`${index}+1`, `${index + 1}`));
    const lines = buildTapeLines(many);
    expect(lines).toHaveLength(TAPE_LINE_LIMIT);
    expect(lines[lines.length - 1].body).toBe("0+1");
    expect(buildTapeLines(many, `${TAPE_LINE_LIMIT + 1}+1`)[0].body).toBe(`${TAPE_LINE_LIMIT + 1}+1`);
    expect(buildTapeLines(many, null, TAPE_LINE_LIMIT * 2)).toHaveLength(TAPE_LINE_LIMIT + 5);
  });
});

describe("definedSymbolOf", () => {
  it("reads the name of a constant definition", () => {
    expect(["R = 4.7kΩ", "mₒ = 2 × 3kg", "12V / R"].map(definedSymbolOf)).toEqual(["R", "mₒ", null]);
  });
});

describe("stepRecall", () => {
  it("walks to the oldest calculation and back to the draft", () => {
    expect(stepRecall(-1, 3, "older")).toBe(0);
    expect(stepRecall(2, 3, "older")).toBe(2);
    expect(stepRecall(1, 3, "newer")).toBe(0);
    expect(stepRecall(0, 3, "newer")).toBe(-1);
    expect(stepRecall(-1, 3, "newer")).toBe(-1);
    expect(stepRecall(-1, 0, "older")).toBe(-1);
  });
});

describe("startsNewExpression", () => {
  it("starts over with a value and continues with an operator", () => {
    for (const text of ["7", ".", "√", "(", "sin(", "R", "π"]) expect(startsNewExpression("confirmed", text)).toBe(true);
    for (const text of ["×", "÷", "+", "-", "²", "^", "×10^", "!", "⁻¹", ")"]) expect(startsNewExpression("confirmed", text)).toBe(false);
  });
  it("never starts over while the expression is being edited", () => {
    expect(startsNewExpression("live", "7")).toBe(false);
    expect(startsNewExpression("hidden", "7")).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { ALPHABET_ROWS, EXPRESSION_CELLS, EXPRESSION_FUNCTION_KEYS, EXPRESSION_KEY_COLUMNS, EXTRA_POWER_KEYS, MATH_CONSTANT_KEYS, PREFIX_KEYS, SHIFT_KEY } from "@/lib/expression-keyboard";
import { evaluateExpression } from "@/lib/units";

/** 画面に並ぶ段。`span` を数えて5列ごとに区切る。 */
const rows = (() => {
  const result: string[][] = [];
  let used = 0;
  for (const cell of EXPRESSION_CELLS) {
    if (used % EXPRESSION_KEY_COLUMNS === 0) result.push([]);
    result[result.length - 1].push(cell.label);
    used += cell.span ?? 1;
  }
  expect(used % EXPRESSION_KEY_COLUMNS).toBe(0);
  return result;
})();

describe("EXPRESSION_CELLS", () => {
  it("follows the number block of a scientific calculator", () => {
    expect(rows).toEqual([
      ["7", "8", "9", "⌫", "AC"],
      ["4", "5", "6", "×", "÷"],
      ["1", "2", "3", "+", "-"],
      ["0", ".", "×10ⁿ", "="],
    ]);
  });
});

describe("function keys", () => {
  it("inserts text the engine evaluates", () => {
    const inserted = (label: string) => {
      const key = [...EXPRESSION_CELLS, ...EXPRESSION_FUNCTION_KEYS, ...EXTRA_POWER_KEYS].find((entry) => entry.label === label);
      if (!key) throw new Error(`no key ${label}`);
      return key.insert ?? key.label;
    };
    expect(evaluateExpression(`3${inserted("x²")}`).siValue).toBe(9);
    expect(evaluateExpression(`2${inserted("x³")}`).siValue).toBe(8);
    expect(evaluateExpression(`4${inserted("x⁻¹")}`).siValue).toBe(0.25);
    expect(evaluateExpression(`2${inserted("xʸ")}4`).siValue).toBe(16);
    expect(evaluateExpression(`3${inserted("×10ⁿ")}2`).siValue).toBe(300);
    expect(evaluateExpression(`5${inserted("x!")}`).siValue).toBe(120);
    expect(evaluateExpression(`${inserted("√")}9`).siValue).toBe(3);
  });
});

describe("ALPHABET_ROWS", () => {
  it("keeps `=` for constant definitions but not the factorial key", () => {
    const keys = ALPHABET_ROWS.flat();
    // キーパッドの `=` は確定なので、`R = 4.7kΩ` の `=` を打つ入口はここだけ。
    expect(keys).toContain("=");
    expect(keys).not.toContain("!");
  });
});

describe("MATH_CONSTANT_KEYS", () => {
  it("are values the engine reads as constants", () => {
    expect(MATH_CONSTANT_KEYS.map(({ symbol }) => symbol)).toEqual(["π", "e"]);
    for (const { symbol, value } of MATH_CONSTANT_KEYS) expect(evaluateExpression(symbol).siValue).toBeCloseTo(value, 10);
  });
});

describe("ALPHABET_ROWS", () => {
  it("covers every lowercase ASCII letter exactly once plus shift and underscore", () => {
    const keys = ALPHABET_ROWS.flat();
    const letters = keys.filter((key) => /^[a-z]$/.test(key));
    expect(new Set(letters).size).toBe(26);
    expect(keys).toContain(SHIFT_KEY);
    expect(keys).toContain("_");
  });
});

describe("PREFIX_KEYS", () => {
  it("are SI prefixes the engine resolves in front of a unit", () => {
    for (const prefix of PREFIX_KEYS) expect(() => evaluateExpression(`1${prefix}m`)).not.toThrow();
  });
});

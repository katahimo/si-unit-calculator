import { describe, expect, it } from "vitest";

import { resolveAnswerForms, resolveAnswerParts, type ValueForm } from "../lib/answer-forms";
import type { NumberBase } from "../lib/number-base";
import { evaluateExpression } from "../lib/units";

const shown = (expression: string, form: ValueForm, activeBase: NumberBase = 10) => {
  const quantity = evaluateExpression(expression, []);
  const forms = resolveAnswerForms({ expression, numeric: quantity.siValue, unit: "", locale: "en-US", maxDigits: 6 });
  return resolveAnswerParts({ activeBase, decimalText: "decimal", form, forms, quantity, unit: "", unitLabel: "" });
};

describe("答えの読み方", () => {
  it("分数・有効数字・科学表記で読み替える", () => {
    expect(shown("1/3", "exact").text).toBe("1/3");
    expect(shown("2.0 / 3.0", "significant").text).toBe("≈ 0.67");
    expect(shown("3 × 10^8", "scientific").scientific).toMatchObject({ exponent: 8 });
  });
  it("その形で出せない行は小数のまま", () => {
    expect(shown("5 × 3", "exact").text).toBe("decimal");
    expect(shown("0.5", "exact").text).toBe("decimal");
  });
  it("自分で割り算を打った有限小数は分数にする", () => {
    expect(shown("1/5", "exact").text).toBe("1/5");
  });
  it("整数だけを選んだ基数で出す", () => {
    expect(shown("255", "decimal", 16).text).toBe("0xFF");
    expect(shown("1/3", "decimal", 16).text).toBe("decimal");
  });
});

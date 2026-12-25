import { describe, expect, it } from "vitest";

import {
  CALCULATOR_TEXT_METRICS,
  EXPRESSION_TEXT_SIZES,
  NOTEBOOK_TEXT_METRICS,
  parseStoredExpressionTextSize,
} from "@/lib/expression-text-size";

describe("式の文字サイズ", () => {
  it("未設定と知らない値は標準になる", () => {
    expect(parseStoredExpressionTextSize(null)).toBe("standard");
    expect(parseStoredExpressionTextSize("extraLarge")).toBe("standard");
  });

  it("保存した段階をそのまま読み戻す", () => {
    for (const size of EXPRESSION_TEXT_SIZES) expect(parseStoredExpressionTextSize(size)).toBe(size);
  });

  it("小・標準・大の順に大きくなる", () => {
    for (const metrics of [CALCULATOR_TEXT_METRICS, NOTEBOOK_TEXT_METRICS]) {
      expect(metrics.small.fontSize).toBeLessThan(metrics.standard.fontSize);
      expect(metrics.standard.fontSize).toBeLessThan(metrics.large.fontSize);
    }
  });
});

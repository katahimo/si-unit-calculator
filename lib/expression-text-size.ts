/**
 * 設定タブの「式の文字サイズ」。電卓の計算ボックスと計算ノートの式の欄が使う。
 * 端末の文字サイズ設定とは別で、こちらは式と答えだけに効く。
 */
export const EXPRESSION_TEXT_SIZES = ["small", "standard", "large"] as const;
export type ExpressionTextSize = (typeof EXPRESSION_TEXT_SIZES)[number];
export const DEFAULT_EXPRESSION_TEXT_SIZE: ExpressionTextSize = "standard";

export type TextMetrics = { fontSize: number; lineHeight: number };

/** 電卓の計算ボックス。式・答え・キャレットがすべてこの値を使う。 */
export const CALCULATOR_TEXT_METRICS: Record<ExpressionTextSize, TextMetrics> = {
  small: { fontSize: 18, lineHeight: 24 },
  standard: { fontSize: 22, lineHeight: 29 },
  large: { fontSize: 26, lineHeight: 34 },
};

/** 計算ノートの `名前=式` の欄（詳細画面と編集シート）。 */
export const NOTEBOOK_TEXT_METRICS: Record<ExpressionTextSize, TextMetrics> = {
  small: { fontSize: 15, lineHeight: 22 },
  standard: { fontSize: 18, lineHeight: 25 },
  large: { fontSize: 22, lineHeight: 30 },
};

export function parseStoredExpressionTextSize(raw: string | null | undefined): ExpressionTextSize {
  return EXPRESSION_TEXT_SIZES.find((size) => size === raw) ?? DEFAULT_EXPRESSION_TEXT_SIZE;
}

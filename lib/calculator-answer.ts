/**
 * 入力欄の式の右に出す答え（`12V / 4.7kΩ = 2.55319 mA`）の状態。
 *
 * - `live`: 打っている途中。薄く出す。
 * - `confirmed`: `=` を押した後。濃く出す。
 * - `hidden`: 式をタップして編集に入った後。式だけを見せる。
 *
 * **印には「どの式に対するものか」を一緒に持たせる。** 式が変われば印は自動的に無効になり `live` へ
 * 戻るので、式を書き換える経路（履歴・サンプル・単位チップ…）のそれぞれで消して回る必要が無い。
 */
export type AnswerMark = { expression: string; kind: "confirmed" | "hidden" };
export type AnswerMode = "live" | AnswerMark["kind"];

export const resolveAnswerMode = (mark: AnswerMark | null, expression: string): AnswerMode =>
  mark && mark.expression === expression ? mark.kind : "live";

const withoutSpaces = (text: string) => text.replace(/\s+/g, "");

/** 答えの前に付ける記号。丸めた値は `≈ 2.6` の形で届くので `=` を重ねない。答えを出さないときは null。 */
export const resolveAnswerPrefix = (mode: AnswerMode, expression: string, valueText: string): string | null => {
  if (!valueText || mode === "hidden") return null;
  // `5cm` を打っただけの段階で「5cm = 5 cm」と繰り返さない（独語などの小数点は `,`）。`=` を押したときは押した反応として出す。
  if (mode === "live" && withoutSpaces(expression) === withoutSpaces(valueText).replace(/(\d),(\d)/, "$1.$2")) return null;
  return valueText.startsWith("≈") ? "" : "= ";
};

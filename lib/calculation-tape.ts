import type { SavedCalculation } from "@/lib/calculator-store";
import type { AnswerMode } from "@/lib/calculator-answer";
import { withLineNumbers } from "@/lib/history-auto-constants";
import { IDENTIFIER_BODY_CHAR_CLASS, IDENTIFIER_START_CHAR_CLASS } from "@/lib/units";

/**
 * 計算ボックスに並べる過去の行（古い順。入力中の行はこの下に続く）。
 * 保存データは計算履歴そのもので、ここは見せ方だけを決める。
 */
export type TapeLine = {
  entry: SavedCalculation;
  lineNumber: number;
  /** 名前を除いた式。 */
  body: string;
};

const DEFINITION_PATTERN = new RegExp(`^\\s*([${IDENTIFIER_START_CHAR_CLASS}][${IDENTIFIER_BODY_CHAR_CLASS}]*)\\s*=\\s*(.*)$`);

export const definedSymbolOf = (expression: string) => DEFINITION_PATTERN.exec(expression)?.[1] ?? null;

/** 最初に並べる行数。保存の上限は500行。 */
export const TAPE_LINE_LIMIT = 40;

/** 古い順に並べた行。`activeId` の行は件数の上限より古くても含める（`▲` でさかのぼったとき）。 */
export function buildTapeLines(history: readonly SavedCalculation[], activeId: string | null = null, limit = TAPE_LINE_LIMIT): TapeLine[] {
  const count = Math.max(limit, history.findIndex((entry) => entry.id === activeId) + 1);
  return withLineNumbers(history).slice(0, count).map((entry): TapeLine => {
    const definition = DEFINITION_PATTERN.exec(entry.expression);
    return { entry, lineNumber: entry.lineNumber as number, body: definition ? definition[2] : entry.expression };
  }).reverse();
}

// 直前の答えに続けて書くキー。それ以外（数字・関数・定数・開き括弧）は新しい式の書き出しとして扱う。
const CONTINUING_START = /^[×÷*/+\-−·^!%²³⁻¹)=,\s]/;

/** `=` で確定した直後に `text` を打ったら、続きではなく新しい式を始めるか。 */
export const startsNewExpression = (mode: AnswerMode, text: string) => mode === "confirmed" && text.length > 0 && !CONTINUING_START.test(text);

/**
 * `▲ ▼` で過去の計算をたどる。位置は履歴の添字（0が最新）で、-1 は「まだ何も呼び出していない」。
 * これ以上進めないときは現在位置のまま返す。
 */
export const stepRecall = (current: number, count: number, direction: "older" | "newer") =>
  direction === "older" ? Math.min(current + 1, count - 1) : Math.max(current - 1, -1);

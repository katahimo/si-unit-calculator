import type { SavedCalculation } from "@/lib/calculator-store";
import type { SavedConstant } from "@/lib/units";

/** 式の中で過去の行を指す名前（`#3`）。行番号は変わらないので、後から計算を足しても指す先がずれない。 */
export const lineReference = (lineNumber: number) => `#${lineNumber}`;

const isLineNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;

/**
 * 履歴（新しい順）の全件に行番号を持たせる。番号を持たない以前の保存データには古い順に振る。
 * 既に付いている番号は変えない——上限を超えて古い行が消えても、残った行の `#3` は同じ行を指し続ける。
 */
export function withLineNumbers(history: readonly SavedCalculation[]): SavedCalculation[] {
  const numbered: SavedCalculation[] = [];
  let previous = 0;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index];
    const keeps = isLineNumber(entry.lineNumber) && entry.lineNumber > previous;
    const lineNumber = keeps ? (entry.lineNumber as number) : previous + 1;
    numbered.push(keeps ? entry : { ...entry, lineNumber });
    previous = lineNumber;
  }
  return numbered.reverse();
}

export const nextLineNumber = (history: readonly SavedCalculation[]) => (history[0]?.lineNumber ?? 0) + 1;

export function historyToAutoConstants(history: readonly SavedCalculation[]): SavedConstant[] {
  return withLineNumbers(history).map((entry) => ({
    symbol: lineReference(entry.lineNumber as number),
    expression: entry.expression,
    quantity: entry.quantity,
    createdAt: entry.createdAt,
  }));
}

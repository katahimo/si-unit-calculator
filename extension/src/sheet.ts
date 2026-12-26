import { resolveAnswerPrefix } from "@/lib/calculator-answer";
import { definedSymbolOf } from "@/lib/calculation-tape";
import { evaluateCalculatorInput } from "@/lib/calculator-input";
import { resolveDisplayUnit } from "@/lib/display-unit";
import { toHalfWidthAscii } from "@/lib/fullwidth-input";
import { lineReference } from "@/lib/history-auto-constants";
import { formatTimeBreakdown } from "@/lib/time-breakdown";
import { analyzeExpression, type ExpressionAnalysis } from "@/lib/unit-input";
import { convertQuantity, formatDimension, formatNumberForLocale, isDimensionless, type Quantity, type SavedConstant, type UnitSystem } from "@/lib/units";

/**
 * 計算の1行。保存するのは打った文字と選んだ表示単位だけで、値は毎回上から計算し直す。
 * 定数のライブラリを持たないので、アプリの recalculateSheet のように「変わった行だけ」を追う必要が無い。
 */
export type SheetLine = {
  id: string;
  /** `#3` の 3。行を消しても変わらない。上から下へ必ず増える。 */
  number: number;
  expression: string;
  /** 選んだ表示単位。空文字は自動。 */
  unit: string;
};

export type LineAnswer = { quantity: Quantity; prefix: string; value: string; unit: string; unitLabel: string; /** 時間の答えを `27 h 46 m 40 s` のように分けた併記。 */ timeBreakdown: string | null };

export type EvaluatedLine = {
  line: SheetLine;
  identifiers: string[];
  analysis: ExpressionAnalysis;
  answer: LineAnswer | null;
  error: Error | null;
};

export type EvaluateOptions = { locale: string; maxDigits: number; system: UnitSystem };

export const createLine = (number: number, expression = ""): SheetLine => ({ id: crypto.randomUUID(), number, expression, unit: "" });

export const nextNumber = (lines: readonly SheetLine[]) => (lines.at(-1)?.number ?? 0) + 1;

/** 打った文字を式の表記にそろえる。`Ω` は PC のキーボードに無いので、`4.7kohm` から直す。 */
export const normalizeTyped = (text: string) =>
  toHalfWidthAscii(text.replace(/[\r\n]+/g, " ")).replace(/(\d\s*[pnuµmkMG]?)ohm/gi, "$1Ω");

const definitionBody = (expression: string) => expression.slice(expression.indexOf("=") + 1);

function describeAnswer(line: SheetLine, quantity: Quantity, analysis: ExpressionAnalysis, { locale, maxDigits, system }: EvaluateOptions): LineAnswer {
  const expressionUnits = analysis.segments.filter((segment) => segment.kind === "unit").map((segment) => segment.text);
  const { unit } = resolveDisplayUnit({ quantity, requestedUnit: line.unit, expressionUnits, system, isAdvancedMode: true });
  const shown = unit
    ? convertQuantity(quantity, unit, locale)
    : { value: quantity.siValue, unit: isDimensionless(quantity.dimension) ? "" : formatDimension(quantity.dimension, locale) };
  const value = formatNumberForLocale(shown.value, locale, maxDigits);
  const body = definedSymbolOf(line.expression) ? definitionBody(line.expression) : line.expression;
  const prefix = resolveAnswerPrefix("live", body, shown.unit ? `${value} ${shown.unit}` : value);
  return { quantity, prefix: prefix ?? "", value: prefix === null ? "" : value, unit, unitLabel: prefix === null ? "" : shown.unit, timeBreakdown: prefix === null ? null : formatTimeBreakdown({ value: shown.value, unit }) };
}

/** 上から順に計算する。各行から見えるのは、それより上の行の答えと、すぐ上で定義された定数。 */
export function evaluateSheet(lines: readonly SheetLine[], options: EvaluateOptions): EvaluatedLine[] {
  const scope = new Map<string, SavedConstant>();
  return lines.map((line) => {
    const constants = [...scope.values()];
    const identifiers = [...scope.keys()];
    const analysis = analyzeExpression(line.expression, identifiers);
    if (!line.expression.trim()) return { line, identifiers, analysis, answer: null, error: null };
    try {
      const { quantity, definition } = evaluateCalculatorInput(line.expression, constants);
      const define = (symbol: string, expression: string) => scope.set(symbol, { symbol, expression, quantity, createdAt: "" });
      define(lineReference(line.number), line.expression);
      if (definition) define(definition.symbol, definition.expression);
      return { line, identifiers, analysis, answer: describeAnswer(line, quantity, analysis, options), error: null };
    } catch (cause) {
      // 計算できない定義の下で、さらに上の古い値を黙って使わせない。
      const symbol = definedSymbolOf(line.expression);
      if (symbol) scope.delete(symbol);
      return { line, identifiers, analysis, answer: null, error: cause instanceof Error ? cause : new Error(String(cause)) };
    }
  });
}

/** 保存データを読み戻す。壊れた行は捨て、番号が上から増える条件を満たさなければ振り直す。 */
export function parseLines(value: unknown): SheetLine[] {
  const lines: SheetLine[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (typeof item !== "object" || item === null || typeof (item as SheetLine).expression !== "string") continue;
    const { expression, id, number, unit } = item as SheetLine;
    const isNext = Number.isSafeInteger(number) && number >= nextNumber(lines);
    const line = createLine(isNext ? number : nextNumber(lines), expression);
    lines.push({ ...line, id: typeof id === "string" && !lines.some((other) => other.id === id) ? id : line.id, unit: typeof unit === "string" ? unit : "" });
  }
  return lines.length ? lines : [createLine(1)];
}

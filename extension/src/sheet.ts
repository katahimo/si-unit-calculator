import { resolveAnswerForms, resolveAnswerParts, VALUE_FORMS, type ValueForm } from "@/lib/answer-forms";
import { resolveAnswerPrefix } from "@/lib/calculator-answer";
import { definedSymbolOf } from "@/lib/calculation-tape";
import { evaluateCalculatorInput } from "@/lib/calculator-input";
import { resolveDisplayUnit } from "@/lib/display-unit";
import { toHalfWidthAscii } from "@/lib/fullwidth-input";
import { lineReference } from "@/lib/history-auto-constants";
import { canRepresentInBase, type NumberBase } from "@/lib/number-base";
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

/** 答えの読み方。全部の行にまとめて効き、その形で出せない行は小数のまま。 */
export const NOTATIONS = [...VALUE_FORMS, "BIN", "OCT", "HEX"] as const;
export type Notation = (typeof NOTATIONS)[number];
const BASES: Partial<Record<Notation, NumberBase>> = { BIN: 2, OCT: 8, HEX: 16 };

export type LineAnswer = {
  quantity: Quantity;
  prefix: string;
  value: string;
  /** 科学表記の指数。value の `…×10` の右上に置く。 */
  exponent: number | null;
  unit: string;
  unitLabel: string;
  /** コピーする文字。 */
  text: string;
  /** 小数のほかに出せる読み方。 */
  offers: Notation[];
  /** 時間の答えを `27 h 46 m 40 s` のように分けた併記。 */
  timeBreakdown: string | null;
};

export type EvaluatedLine = {
  line: SheetLine;
  identifiers: string[];
  analysis: ExpressionAnalysis;
  answer: LineAnswer | null;
  error: Error | null;
};

export type EvaluateOptions = { locale: string; maxDigits: number; notation: Notation; system: UnitSystem };

export const createLine = (number: number, expression = ""): SheetLine => ({ id: crypto.randomUUID(), number, expression, unit: "" });

export const nextNumber = (lines: readonly SheetLine[]) => (lines.at(-1)?.number ?? 0) + 1;

/** 打った文字を式の表記にそろえる。`Ω` は PC のキーボードに無いので、`4.7kohm` から直す。 */
export function normalizeTyped(text: string, locale: string): string {
  const typed = toHalfWidthAscii(text.replace(/[\r\n]+/g, " ")).replace(/(\d\s*[pnuµmkMG]?)ohm/gi, "$1Ω");
  // 独語などのテンキーは小数点に `,` を打つ。`,` を引数の区切りに使う関数は atan2 だけ。
  const isDecimalComma = (1.5).toLocaleString(locale).includes(",") && !typed.includes("atan2");
  return isDecimalComma ? typed.replace(/(\d),(?=\d)/g, "$1.") : typed;
}

const definitionBody = (expression: string) => expression.slice(expression.indexOf("=") + 1);

function describeAnswer(line: SheetLine, quantity: Quantity, analysis: ExpressionAnalysis, { locale, maxDigits, notation, system }: EvaluateOptions): LineAnswer {
  const expressionUnits = analysis.segments.filter((segment) => segment.kind === "unit").map((segment) => segment.text);
  const { unit } = resolveDisplayUnit({ quantity, requestedUnit: line.unit, expressionUnits, system, isAdvancedMode: true });
  const shown = unit
    ? convertQuantity(quantity, unit, locale)
    : { value: quantity.siValue, unit: isDimensionless(quantity.dimension) ? "" : formatDimension(quantity.dimension, locale) };
  const isDefinition = definedSymbolOf(line.expression) !== null;
  const body = isDefinition ? definitionBody(line.expression) : line.expression;
  const forms = resolveAnswerForms({ expression: body, numeric: shown.value, unit, locale, maxDigits });
  const offers: Notation[] = VALUE_FORMS.filter((form) => form !== "decimal" && forms[form]);
  // 表示単位が付いていると画面の数値と SI の値が違うので、2進などでは出さない。
  if (!unit && canRepresentInBase(quantity)) offers.push("BIN", "OCT", "HEX");

  const used = offers.includes(notation) ? notation : "decimal";
  const base = BASES[used];
  const form = base ? "decimal" : (used as ValueForm);
  const decimalText = formatNumberForLocale(shown.value, locale, maxDigits);
  const { scientific, text: value } = resolveAnswerParts({ activeBase: base ?? 10, decimalText, form, forms, quantity, unit, unitLabel: "" });
  const withUnit = (text: string) => (shown.unit ? `${text} ${shown.unit}` : text);
  // `5` と `R = 5cm` には同じ答えをくり返さない。`100km/h` には出す（答えの単位を押さないと換算できない）。
  // `1/3` を分数で読んだときも、同じ字面でも出す（消えると切り替わったと分からない）。
  const mode = shown.unit && !isDefinition ? "confirmed" : "live";
  const prefix = resolveAnswerPrefix(mode, body, withUnit(value)) ?? resolveAnswerPrefix("live", body, withUnit(decimalText));
  if (prefix === null) return { exponent: null, offers, prefix: "", quantity, text: "", timeBreakdown: null, unit, unitLabel: "", value: "" };
  return {
    exponent: scientific?.exponent ?? null,
    offers,
    prefix,
    quantity,
    text: withUnit(value),
    timeBreakdown: used === "decimal" || used === "significant" ? formatTimeBreakdown({ value: shown.value, unit }) : null,
    unit,
    unitLabel: shown.unit,
    // 丸めた印（≈）は文字列の方にだけ付いている。
    value: scientific ? `${value.startsWith("≈") ? "≈ " : ""}${scientific.mantissa}×10` : value,
  };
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
      const { quantity, definition } = evaluateCalculatorInput(line.expression, constants, { allowLineReferences: true });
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

import { findExactValue, isTerminatingDecimalFraction, type ExactValue } from "@/lib/exact-value";
import { canRepresentInBase, formatInBaseParts, type NumberBase } from "@/lib/number-base";
import { inferSignificantDigits, significantDigitsAfterConversion, toScientificNotation, toSignificantDecimal } from "@/lib/significant-figures";
import { analyzeExpression, hasDivisionOperator } from "@/lib/unit-input";
import type { Quantity } from "@/lib/units";

export const VALUE_FORMS = ["decimal", "significant", "exact", "scientific"] as const;
export type ValueForm = (typeof VALUE_FORMS)[number];

/** 答えの小数以外の読み方。その形で出しても意味が無いものは null。 */
export type AnswerForms = {
  significant: ReturnType<typeof toSignificantDecimal>;
  exact: ExactValue | null;
  scientific: ReturnType<typeof toScientificNotation>;
};

export const NO_ANSWER_FORMS: AnswerForms = { significant: null, exact: null, scientific: null };

/** 入力中の行と過去の行が同じ規則で読み替わるよう、必ずこの関数を通す。 */
export function resolveAnswerForms({ expression, numeric, unit, locale, maxDigits }: {
  expression: string;
  /** 画面に出している数値（表示単位へ換算済み）。 */
  numeric: number;
  /** 換算に使った表示単位。SI表記のままなら空文字。 */
  unit: string;
  locale: string;
  /** 有効数字を読めない科学表記の桁数。省くと10桁。 */
  maxDigits?: number;
}): AnswerForms {
  // °C・°F への換算を挟むと桁では追えなくなるので null に落ちる。
  const significantDigits = significantDigitsAfterConversion(inferSignificantDigits(expression), unit);
  const scientific = toScientificNotation(numeric, { significantDigits, locale, maxDigits });
  const found = findExactValue(numeric);
  return {
    significant: toSignificantDecimal(numeric, { significantDigits, locale }),
    // 有限小数（0.051 → 51/1000）は言い換えになっていないので出さない。ただし `1/5` のように自分で
    // 割り算を打ったときは分数の形を求めていると読めるので出す。単位の中の `/` は割り算に数えない。
    exact: found && (!isTerminatingDecimalFraction(found) || hasDivisionOperator(analyzeExpression(expression).segments)) ? found : null,
    // 指数が0の科学表記は、小数や有効数字と一字一句同じものになる。
    scientific: scientific && scientific.exponent !== 0 ? scientific : null,
  };
}

/**
 * 画面に出す答え。科学表記だけは指数を小さい字で上に寄せて描くので、分けて持つ
 * （上付き数字は等幅フォントに無く、1つの文字列では等倍で描かれる）。
 */
export type AnswerParts = { text: string; scientific: { mantissa: string; exponent: number; unitLabel: string } | null };

export function resolveAnswerParts({ activeBase, decimalText, form, forms, quantity, unit, unitLabel }: {
  activeBase: NumberBase;
  decimalText: string;
  form: ValueForm;
  forms: AnswerForms;
  quantity: Quantity;
  unit: string;
  unitLabel: string;
}): AnswerParts {
  const withUnit = (text: string) => (unitLabel ? `${text} ${unitLabel}` : text);
  if (form === "scientific" && forms.scientific) {
    const { exponent, mantissa, text } = forms.scientific;
    return { text: withUnit(text), scientific: { exponent, mantissa, unitLabel } };
  }
  if (form === "significant" && forms.significant) return { text: withUnit(forms.significant.text), scientific: null };
  if (form === "exact" && forms.exact) return { text: withUnit(forms.exact.text), scientific: null };
  // 表示単位が付いていると画面の数値と siValue が食い違う（200% の siValue は 2）ので、基数表記にしない。
  const base = form === "decimal" && activeBase !== 10 && !unit && canRepresentInBase(quantity) ? formatInBaseParts(quantity.siValue, activeBase) : null;
  return { text: base ? `${base.sign}${base.prefix}${base.digits}` : decimalText, scientific: null };
}

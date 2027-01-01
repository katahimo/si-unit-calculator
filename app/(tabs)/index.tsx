// className を使わないので NativeWind の包み（全要素にフックが付く）を外す。使うのは ScreenContainer の中だけ。
/** @jsxImportSource react */
import { Fragment, memo, useCallback, useEffect, useInsertionEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextStyle,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CALCULATOR_BANNER_HEIGHT, CalculatorBannerAd } from "@/components/ads/calculator-banner-ad";
import { ScreenContainer } from "@/components/screen-container";
import { GOOGLE_PLAY_BAR_HEIGHT, GooglePlayBar, GooglePlayCard, useGooglePlayBar } from "@/components/store/google-play";
import { useIsWideWeb } from "@/hooks/use-is-wide-web";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ConstantEditorSheet } from "@/components/ui/constant-editor-sheet";
import { HiddenExpressionInput } from "@/components/ui/hidden-expression-input";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { ExpressionCaret, ExpressionPiece } from "@/components/ui/expression-tokens";
import { ExpressionKeyboard } from "@/components/ui/expression-keyboard";
import { type ThemeColorPalette } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { useAds } from "@/lib/ads-provider";
import { isSampleCategoryVisible, isUnitGroupVisible, isUnitVisible, visibleUnits } from "@/lib/advanced-display";
import { resolveSheetKeyboardLayout, SHEET_PADDING_BOTTOM } from "@/lib/sheet-layout";
import { CALCULATOR_TEXT_METRICS, type TextMetrics } from "@/lib/expression-text-size";
import { resolveCalculatorLayout, scaleFontSizes, type CalculatorLayout } from "@/lib/calculator-layout";
import { PREFIX_KEYS, type KeyboardTool } from "@/lib/expression-keyboard";
import { toHalfWidthAscii } from "@/lib/fullwidth-input";
import { buildCaretPreview, normalizeSelection } from "@/lib/expression-caret";
import { useCalculatorStore, type SavedCalculation, type SheetSnapshot } from "@/lib/calculator-store";
import { diagnoseCalculatorInput, evaluateCalculatorInput, isDiagnosableInputError } from "@/lib/calculator-input";
import { NO_ANSWER_FORMS, resolveAnswerForms, resolveAnswerParts, VALUE_FORMS, type AnswerForms, type AnswerParts, type ValueForm } from "@/lib/answer-forms";
import { resolveAnswerMode, resolveAnswerPrefix, type AnswerMark } from "@/lib/calculator-answer";
import { resolveDisplayUnit } from "@/lib/display-unit";
import { resolveStartupExpression } from "@/lib/calculator-startup-expression";
import { UnitRail } from "@/components/ui/unit-rail";
import { useUnitRail } from "@/hooks/use-unit-rail";
import { buildTapeLines, startsNewExpression, stepRecall, TAPE_LINE_LIMIT, type TapeLine } from "@/lib/calculation-tape";
import { recalculateSheet, sheetScopeFor, type DescribeLine, type SheetChange } from "@/lib/sheet-recalculation";
import { useGlobalSettings } from "@/lib/global-settings";
import { lineReference, nextLineNumber } from "@/lib/history-auto-constants";
import { localizedText, type AppLanguage } from "@/lib/i18n";
import { BASE_META, canRepresentInBase, canSwitchBaseInput, isBaseDigitAllowed, NUMBER_BASES, parseBaseInput, reinterpretBaseInput, sanitizeBaseInput, type NumberBase } from "@/lib/number-base";
import { getCalculatorQuickShortcut } from "@/lib/quick-shortcuts";
import { usePro } from "@/lib/revenuecat-provider";
import { UnitError, unitErrorMessage } from "@/lib/unit-errors";
import { getUnitExplanation } from "@/lib/unit-explanations";
import UnitCalculatorWidget from "@/widgets/UnitCalculatorWidget";
import { SAMPLE_CALCULATIONS, SAMPLE_CATEGORIES, type SampleCalculation } from "@/lib/sample-calculations";
import { orderSampleCategoriesForLanguage, orderSamplesForLanguage } from "@/lib/locale-relevance";
import { unitExamplesFromHistory } from "@/lib/unit-context-suggestions";
import {
  analyzeExpression,
  requiredUnitGroupFromError,
  prefixEntryStillValid,
  resolvePrefixKeyPress,
  shouldResetPaletteForKey,
  shouldResetPaletteForInput,
  getUnitSuggestions,
  replaceExpressionRange,
  type ExpressionSegment,
  type UnitSuggestion,
} from "@/lib/unit-input";
import { convertQuantity, formatDimension, formatNumberForLocale, formatQuantity, getCompatibleUnitGroups, getGroupUnitsForSystem, getRegionalUnits, getUnitRegistration, isDimensionless, UNIT_GROUPS, type UnitGroup, type UnitOption } from "@/lib/units";
import { WEB_CALCULATOR_MAX_WIDTH, WEB_DIALOG_MAX_WIDTH, WEB_SHEET_MAX_WIDTH, webMaxWidth } from "@/lib/web-max-width";

// 結果の見せ方。小数を先頭にする（分数・π や科学表記で出せる値の方が少ないため、既定は常に小数）。
// exact・scientific は出せるときだけチップを並べる（押しても何も変わらないボタンを作らない）。
// 結果の値の読み方。significant（有効数字で丸めた小数）は decimal と別物で、`0.9` に対して
// `0.90` のように**末尾の0を保った**桁を出す。scientific は 10のべきへ直した形。
// 科学表記のチップは記号そのものを出す（10ⁿ は言語に依らず読める表記で、独語の
// "Wissenschaftlich" のような長い語だとチップ列が1行に収まらない）。読み上げ用のラベルだけ
// copy.scientificForm を使う。**キーパッド上の編集キー（×10ⁿ）と同じ字面にしないこと**——
// あちらは式に `×10^` を挿入するキーで、こちらは表示の読み替えなので、同じ見た目だと
// 「押すと式が変わるのか表示が変わるのか」が区別できない（進数チップと入力バーを
// 分けたときと同じ失敗）。
const SCIENTIFIC_FORM_LABEL = "10ⁿ";
// 表示単位の初期値・AC後の値。空文字は「表示単位を指定しない＝SI標準で出す」という意味。
// 以前は "cm" を入れていたが、これだと 3 のような無次元の値を打った瞬間に「cm へ変換できません」
// という的外れなエラーが出るうえ、進数チップの表示条件（表示単位が空）も満たせず、
// 単位の付かない数値に対する機能が丸ごと到達不能になっていた。長さの単位が要るときは
// 結果カードの単位チップから1タップで選べるので、初期状態では何も指定しない。
const DEFAULT_TARGET_UNIT = "";
// 16進の入力モード専用。キーパッド本体の配置は変えず、直上に小さな別の行として出す。
const HEX_LETTER_KEYS = ["A", "B", "C", "D", "E", "F"];

// 定数の定義は見つけにくい機能なので、過去の計算がまだ無い画面に例を1行だけ出す。
const DEFINITION_EXAMPLE = "R = 4.7kΩ";
// 進数入力モード中に押せてはいけないキー（演算子・小数点・括弧）。16進の桁のまま演算に入ると
// 評価器が解釈できないため、まず = で10進へ確定させてから通常の式に組み込む運用にする。
const BASE_INPUT_DISABLED_KEYS = ["(", ")", "÷", "×", "-", "+", ".", "√", "²", "^", "!", "×10^"];
// SI接頭語のキー。単位の英字はキーパッドに無く、レールに出る候補（kΩ・mA…）で足りない組み合わせ
// （MΩ・nF・GPa など）はOSのキーボードを出さないと打てなかった。押すと接頭語1文字が入り、
// **その直後にレールがその接頭語で始まる単位を候補に出す**（lib/unit-input.ts の綴り一致優先）。
// マイクロはマイクロ記号 µ(U+00B5)。ギリシャ小文字の μ(U+03BC) は定数名用で別コードポイント。
// 範囲はピコ〜ギガに絞る（この電卓が扱う電気・機械の量はこの間に収まる）。
const isPrefixKey = (key: string) => (PREFIX_KEYS as readonly string[]).includes(key);

// キーパッドのセルの内側の余白。**キーの当たり判定（hitSlop）と必ず同じ値にすること。**
// この余白は `keyCell`（外側のView）に付いていて、キー本体（Pressable）は
// `layout.keyHeight` ちょうどの矩形しか持たない。RNの当たり判定は Pressable 自身の矩形なので、
// **この余白はどこにも効かない死に領域になる**——隣り合うキーの間には両側ぶん（6dp）の穴が空き、
// 継ぎ目に指が落ちると何も起きない。さらに最下段では `=` の当たり判定が 42dp（Material の
// 最小 48dp を下回る）になり、狙いが少し下へ逸れるとタブバーの「設定」に当たって画面ごと
// 切り替わっていた（実機で報告された）。hitSlop でセル全体を当たり判定にして塞ぐ。
// Androidでは hitSlop は親の矩形までしか届かないが、セル（keyHeight + 上下の余白）の内側に
// 収まっているので全量が効く。
// 計算ボックスの枠の外に出す行番号の幅（`#500` が入る）。
const LINE_NUMBER_WIDTH = 30;

// 行の右端の削除ボタンの幅。
const LINE_DELETE_WIDTH = 26;
// 案内（コピーした・行を削除した）を出しておく時間。
const NOTICE_DURATION_MS = 6000;
const EMPTY_DRAFT = { expression: "", targetUnit: "" };

/**
 * 単位を押したときに、その行のすぐ下へ出す候補。式の中の単位か、答えの表示単位か。
 * どの式に対するものかを持たせ、式が変わったら自動で閉じる。
 */
type UnitMenu =
  | { kind: "expression"; expression: string; start: number; end: number; text: string; canonical?: string; isUnknown: boolean }
  | { kind: "answer"; expression: string };

const unitMenuFor = (expression: string, segment: ExpressionSegment): UnitMenu =>
  ({ kind: "expression", expression, start: segment.start, end: segment.end, text: segment.text, canonical: segment.canonical, isUnknown: segment.kind === "unknown-unit" });

/** 過去の行の答えを、計算したときの表示単位で作り直す。 */
const tapeAnswerCache = new WeakMap<SavedCalculation, { key: string; answer: TapeAnswer }>();
type TapeAnswer = { decimalText: string; forms: AnswerForms; unit: string; unitLabel: string };
function resolveTapeAnswer(entry: SavedCalculation, locale: string, resultDigits: number, unitsKey: string): TapeAnswer {
  // 計算を1つ足すたびに全行を解析し直さない。
  const key = `${locale}|${resultDigits}|${unitsKey}`;
  const cached = tapeAnswerCache.get(entry);
  if (cached?.key === key) return cached.answer;
  const { quantity, targetUnit } = entry;
  let answer: TapeAnswer;
  try {
    if (!targetUnit) throw new Error("SI");
    const converted = convertQuantity(quantity, targetUnit, locale);
    answer = { decimalText: `${formatNumberForLocale(converted.value, locale, resultDigits)} ${converted.unit}`, forms: resolveAnswerForms({ expression: entry.expression, numeric: converted.value, unit: targetUnit, locale, maxDigits: resultDigits }), unit: targetUnit, unitLabel: converted.unit };
  } catch {
    // 表示単位が無い・もう使えない（消した自作単位など）行は SI 表記で出す。
    answer = { decimalText: formatQuantity(quantity, undefined, locale, resultDigits), forms: resolveAnswerForms({ expression: entry.expression, numeric: quantity.siValue, unit: "", locale, maxDigits: resultDigits }), unit: "", unitLabel: isDimensionless(quantity.dimension) ? "" : formatDimension(quantity.dimension, locale) };
  }
  tapeAnswerCache.set(entry, { key, answer });
  return answer;
}

/**
 * 式の右に出す答え。科学表記の指数だけ小さい Text に分ける（上付き数字は等幅フォントに無い）。
 * 単位は別に押せて、押すとその行の下に表示単位の候補が出る。
 */
function AnswerText({ isUnitActive = false, onPressUnit, parts, prefix, style, styles, unitLabel, unitName }: {
  /** この単位の候補を開いている間。どの単位が変わるかを示すため、選択中の候補と同じ色で塗る。 */
  isUnitActive?: boolean;
  onPressUnit: () => void;
  parts: AnswerParts;
  prefix: string;
  style: StyleProp<TextStyle>;
  styles: CalculatorStyles;
  unitLabel: string;
  unitName: string;
}) {
  const { scientific } = parts;
  const suffix = unitLabel ? ` ${unitLabel}` : "";
  const splits = !scientific && suffix !== "" && parts.text.endsWith(suffix);
  const unit = scientific ? scientific.unitLabel : splits ? unitLabel : "";
  return (
    <>
      <Text style={style}>{scientific ? `${prefix}${scientific.mantissa}×10` : `${prefix}${splits ? parts.text.slice(0, -suffix.length) : parts.text}`}</Text>
      {scientific ? <Text style={[style, styles.answerExponent]}>{scientific.exponent < 0 ? `−${Math.abs(scientific.exponent)}` : String(scientific.exponent)}</Text> : null}
      {unit ? (
        <Pressable accessibilityLabel={`${unitName} ${unit}`} accessibilityRole="button" hitSlop={6} onPress={onPressUnit} style={({ pressed }) => [styles.answerUnit, isUnitActive && styles.unitActive, pressed && styles.pressed]}>
          <Text style={[style, styles.answerUnitText, isUnitActive && styles.unitActiveText]}>{unit}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const segmentStyle = (styles: CalculatorStyles, kind: ExpressionSegment["kind"]) =>
  kind === "unit" ? styles.tokenUnit
    : kind === "unknown-unit" || kind === "unknown-identifier" ? styles.tokenUnknown
    : kind === "identifier" ? styles.tokenIdentifier
    : kind === "number" ? styles.tokenNumber
    : styles.tokenOperator;

type LineView = TapeLine & TapeAnswer;

type PastLineProps = {
  activeBase: NumberBase;
  colors: ThemeColorPalette;
  copy: typeof EN_COPY;
  identifiers: string[];
  line: LineView;
  onDelete: (entry: SavedCalculation) => void;
  onInsertReference: (reference: string) => void;
  onOpen: (entry: SavedCalculation, options: OpenLineOptions) => void;
  styles: CalculatorStyles;
  valueForm: ValueForm;
};

const isShallowEqual = <T extends object>(left: T, right: T) =>
  (Object.keys(left) as (keyof T)[]).every((key) => Object.is(left[key], right[key]));

/**
 * 過去の行を描き直さなくてよいか。`line` は行の一覧を作り直すたびに新しいオブジェクトになり、`identifiers` は
 * 計算を足すたびに1つ増えるので、参照ではなく中身で比べる。名前は、その行の式に出てくるものだけを見る。
 */
function isSamePastLine(previous: PastLineProps, next: PastLineProps) {
  const { identifiers: previousNames, line: previousLine, ...previousRest } = previous;
  const { identifiers: nextNames, line: nextLine, ...nextRest } = next;
  if (!isShallowEqual(previousRest, nextRest) || !isShallowEqual(previousLine, nextLine)) return false;
  if (previousNames === nextNames) return true;
  const used = (names: string[]) => names.filter((name) => nextLine.entry.expression.includes(name)).sort().join(" ");
  return used(previousNames) === used(nextNames);
}
type OpenLineOptions = { caret?: number; answer?: "confirmed" | "hidden"; menu?: UnitMenu };

/** 編集していない行。押した場所にキャレットを置いて、その行を編集中にする。 */
const PastLine = memo(function PastLine({ activeBase, colors, copy, identifiers, line, onDelete, onInsertReference, onOpen, styles, valueForm }: PastLineProps) {
  const { entry } = line;
  const { expression } = entry;
  const segments = useMemo(() => analyzeExpression(expression, identifiers).segments, [expression, identifiers]);
  const reference = lineReference(line.lineNumber);
  const parts = resolveAnswerParts({ activeBase, decimalText: line.decimalText, form: valueForm, forms: line.forms, quantity: entry.quantity, unit: line.unit, unitLabel: line.unitLabel });
  const prefix = entry.failed ? null : resolveAnswerPrefix("live", line.body, parts.text);
  return (
    <View style={styles.sheetLine}>
      {/* 番号を押すと、その行の答えを式へ入れる。 */}
      <Pressable accessibilityLabel={copy.insertLine(reference)} accessibilityRole="button" hitSlop={{ left: 12, right: 4 }} onPress={() => onInsertReference(reference)} style={({ pressed }) => [styles.lineNumber, pressed && styles.pressed]}>
        <Text numberOfLines={1} style={styles.lineNumberText}>{reference}</Text>
      </Pressable>
      <Pressable
        accessibilityLabel={`${expression} ${prefix === null ? "" : `${prefix}${parts.text}`}`.trim()}
        onPress={() => onOpen(entry, { answer: "hidden" })}
        style={[styles.lineBody, styles.expressionTokens, styles.lineDivider]}
      >
        {segments.map((segment) => {
          const isUnit = segment.kind === "unit" || segment.kind === "unknown-unit";
          return (
            <ExpressionPiece
              key={segment.start}
              length={segment.text.length}
              onPlaceCaret={(caret) => onOpen(entry, { answer: "hidden", caret: isUnit ? segment.end : caret, menu: isUnit ? unitMenuFor(expression, segment) : undefined })}
              proportional
              start={segment.start}
              style={null}
            >
              <Text style={segmentStyle(styles, segment.kind)}>{segment.text}</Text>
            </ExpressionPiece>
          );
        })}
        {prefix === null ? null : (
          <Pressable onPress={() => onOpen(entry, { answer: "confirmed" })} style={styles.answer}>
            <AnswerText
              onPressUnit={() => onOpen(entry, { answer: "confirmed", menu: { kind: "answer", expression } })}
              parts={parts}
              prefix={prefix}
              style={[styles.answerText, styles.answerTextPast]}
              styles={styles}
              unitLabel={line.unitLabel}
              unitName={copy.outputUnit}
            />
          </Pressable>
        )}
        {entry.failed ? <Text style={styles.lineFailed}>{copy.lineFailed}</Text> : null}
      </Pressable>
      <DeleteLineButton colors={colors} label={copy.deleteLine(reference)} onPress={() => onDelete(entry)} styles={styles} />
    </View>
  );
}, isSamePastLine);

function DeleteLineButton({ colors, label, onPress, styles }: { colors: ThemeColorPalette; label: string; onPress: () => void; styles: CalculatorStyles }) {
  return (
    <Pressable accessibilityLabel={label} accessibilityRole="button" hitSlop={{ right: 12 }} onPress={onPress} style={({ pressed }) => [styles.lineDelete, pressed && styles.pressed]}>
      <IconSymbol name="xmark" size={13} color={colors.muted} />
    </Pressable>
  );
}

const RECENT_UNIT_LIMIT = 8;
// 掛け算・割り算の相手の候補を引くときに走査する履歴の件数（新しい方から）。
const HISTORY_UNIT_EXAMPLE_LIMIT = 80;

// 英語のキー集合を正にして、言語を足したときにキー漏れがその言語のブロックで型エラーになるようにする。
// 引数を取るメッセージ（unresolvedUnit系・unitDoesNotFit等）が混ざるため、EN_COPYのas constは外し、
// COPYの型はRecord<AppLanguage, typeof EN_COPY>で両言語の値の形（string/関数）を揃える。
const EN_COPY = {
  pickUnit: "Choose a registered unit", speedTitle: "Distance, time & speed", speedFormula: "Speed = distance ÷ time     Distance = speed × time", findSpeed: "Find speed", findDistance: "Find distance", findTime: "Find time", unitSearch: "Search units, names, or categories", copied: "Calculation copied", copy: "Copy", unitDetails: "Unit details", siConversion: "SI conversion", commonUse: "Common use", close: "Close", advancedMath: "Advanced math", insertUnitTitle: "Search a unit to insert", saveTemplate: "Save", samples: "Examples", keyboardKey: "Keyboard", outputUnit: "Display unit", registered: "Registered", supported: "Supported, not listed", unknown: "Not a usable unit", unknownHint: "Check the symbol or pick a candidate below.", use: "Use", noUnit: "SI base", compatible: "Fits this result", allCandidates: "Closest candidates", hintComplete: "Finish", more: "More", showAs: "Show as", aliasNote: "same as", noSearchResults: "No unit matches this search.", noSearchResultsHint: "Try a different symbol, name, or category.", noCompatibleUnits: "No named unit fits this result.", noCompatibleUnitsHint: "The SI form above is the only way to read it.",
  cannotConvertUnit: "Could not convert to this unit.",
  unresolvedUnitSuggestion: (text: string, canonical: string) => `“${text}” is not a usable unit. Did you mean ${canonical}?`,
  unresolvedUnitUnknown: (text: string) => `“${text}” is not a registered or supported unit.`,
  enterExpression: "Enter an expression.",
  unitDoesNotFit: (unit: string) => `“${unit}” does not fit — showing the SI base value.`,
  speedExampleReady: "Speed example ready: distance ÷ time.",
  pressureExampleReady: "Pressure example ready: force ÷ area.",
  chooseSampleToStart: "Choose a sample calculation to begin.",
  savedItemLoaded: "Saved item loaded.",
  couldNotCopyCalculation: "Could not copy this calculation.",
  expressionPlaceholder: "Example: 1kΩ × 1mA",
  deleteKey: "Delete", caretLeft: "Move cursor left", caretRight: "Move cursor right",
  clearAllKey: "Clear all",
  skip: "Skip",
  getStarted: "Get started",
  next: "Next",
  constantSaved: (symbol: string) => `Saved constant ${symbol}.`,
  historySaveFailed: "Calculated, but could not save the history entry on this device.",
  expressionCalculationFailed: "Could not calculate this expression.",
  baseInput: "Base input",
  decimalForm: "Decimal", significantForm: "Significant figures", significantFormShort: "Sig. fig.", exactForm: "Exact", scientificForm: "Scientific notation",
  sampleConfirmTitle: "Load an example?",
  sampleConfirmMessage: "The expression you have typed will be replaced.",
  sampleConfirmButton: "Load",
  incompleteHint: "Keep typing — the result appears as soon as the expression is complete.",
    lineFailed: "Cannot calculate", deleteLine: (r: string) => `Delete ${r}`, lineDeleted: (r: string) => `Deleted ${r}.`, undo: "Undo", allDeleted: "Deleted all calculations.", deleteAllTitle: "Delete all calculations?", deleteAllMessage: (n: number) => `Lines to delete: ${n}. Saved constants are kept.`, deleteAllConfirm: "Delete all", olderLines: "Show earlier lines", newLine: "New line",
  insertLine: (r: string) => `Insert ${r} into the expression`,
  defineHint: "Define a constant — then use it later, like 12V / R",
};
const COPY: Record<AppLanguage, typeof EN_COPY> = {
  en: EN_COPY,
  ja: {
    pickUnit: "登録済み単位から選択", speedTitle: "距離・時間・速度", speedFormula: "速度 ＝ 距離 ÷ 時間　　距離 ＝ 速度 × 時間", findSpeed: "速度を求める", findDistance: "距離を求める", findTime: "時間を求める", unitSearch: "単位・読み・カテゴリを検索", copied: "計算結果をコピーしました", copy: "コピー", unitDetails: "単位の説明", siConversion: "SI換算", commonUse: "主な利用分野", close: "閉じる", advancedMath: "上級の数学機能", insertUnitTitle: "単位を検索して入力", saveTemplate: "保存", samples: "サンプル", keyboardKey: "キーボード", outputUnit: "表示単位", registered: "登録済み", supported: "計算対応（候補外）", unknown: "使えない単位", unknownHint: "記号を確認するか、下の候補から選んでください。", use: "使う", noUnit: "SI標準", compatible: "この結果に合う単位", allCandidates: "近い候補", hintComplete: "確定", more: "他", showAs: "表示単位", aliasNote: "＝", noSearchResults: "一致する単位が見つかりません。", noSearchResultsHint: "別の記号・名前・カテゴリでも試してください。", noCompatibleUnits: "この結果に合う単位はありません。", noCompatibleUnitsHint: "上のSI表記がこの値の読み方です。",
    cannotConvertUnit: "この単位へは変換できません。",
    unresolvedUnitSuggestion: (text: string, canonical: string) => `「${text}」は使えません。${canonical} に修正できます。`,
    unresolvedUnitUnknown: (text: string) => `「${text}」は未登録・未対応の単位です。`,
    enterExpression: "式を入力してください。",
    unitDoesNotFit: (unit: string) => `「${unit}」は合わないため、SI標準で表示しました。`,
    speedExampleReady: "速度の例を準備しました：距離 ÷ 時間",
    pressureExampleReady: "圧力の例を準備しました：力 ÷ 面積",
    chooseSampleToStart: "サンプル計算式を選んで試せます。",
    savedItemLoaded: "保存した項目を読み込みました。",
    couldNotCopyCalculation: "計算結果をコピーできませんでした。",
    expressionPlaceholder: "例：1kΩ × 1mA",
    deleteKey: "一文字削除", caretLeft: "カーソルを左へ", caretRight: "カーソルを右へ",
    clearAllKey: "全消去",
    skip: "スキップ",
    getStarted: "はじめる",
    next: "次へ",
    constantSaved: (symbol: string) => `定数 ${symbol} を保存しました。`,
    historySaveFailed: "計算しましたが、履歴を端末内へ保存できませんでした。",
    expressionCalculationFailed: "式を計算できませんでした。",
    baseInput: "進数入力",
    decimalForm: "小数", significantForm: "有効数字", significantFormShort: "有効数字", exactForm: "分数・π", scientificForm: "科学表記",
    sampleConfirmTitle: "サンプルを読み込みますか？",
    sampleConfirmMessage: "入力中の式は置き換えられます。",
    sampleConfirmButton: "読み込む",
    incompleteHint: "続けて入力すると、式が完成した時点で結果が出ます。",
    lineFailed: "計算できません", deleteLine: (r: string) => `${r} を削除`, lineDeleted: (r: string) => `${r} を削除しました。`, undo: "元に戻す", allDeleted: "計算をすべて削除しました。", deleteAllTitle: "計算をすべて削除しますか？", deleteAllMessage: (n: number) => `${n}行をすべて削除します。保存済みの定数は残ります。`, deleteAllConfirm: "すべて削除", olderLines: "前の行を表示", newLine: "新しい行",
    insertLine: (r: string) => `${r} を式に入れる`,
    defineHint: "定数を定義 — あとで 12V / R のように使える",
  },
  es: {
    pickUnit: "Elige una unidad registrada", speedTitle: "Distancia, tiempo y velocidad", speedFormula: "Velocidad = distancia ÷ tiempo     Distancia = velocidad × tiempo", findSpeed: "Calcular velocidad", findDistance: "Calcular distancia", findTime: "Calcular tiempo", unitSearch: "Buscar unidades, nombres o categorías", copied: "Cálculo copiado", copy: "Copiar", unitDetails: "Detalles de la unidad", siConversion: "Conversión SI", commonUse: "Uso común", close: "Cerrar", advancedMath: "Matemáticas avanzadas", insertUnitTitle: "Buscar una unidad para insertar", saveTemplate: "Guardar", samples: "Ejemplos", keyboardKey: "Teclado", outputUnit: "Unidad mostrada", registered: "Registrada", supported: "Compatible, sin listar", unknown: "Unidad no válida", unknownHint: "Revisa el símbolo o elige un candidato abajo.", use: "Usar", noUnit: "Base SI", compatible: "Compatible con este resultado", allCandidates: "Candidatos más cercanos", hintComplete: "Completar", more: "Más", showAs: "Mostrar como", aliasNote: "igual a", noSearchResults: "Ninguna unidad coincide con esta búsqueda.", noSearchResultsHint: "Prueba otro símbolo, nombre o categoría.", noCompatibleUnits: "Ninguna unidad con nombre encaja con este resultado.", noCompatibleUnitsHint: "La forma SI de arriba es la única manera de leerlo.",
    cannotConvertUnit: "No se pudo convertir a esta unidad.",
    unresolvedUnitSuggestion: (text: string, canonical: string) => `“${text}” no es una unidad válida. ¿Quisiste decir ${canonical}?`,
    unresolvedUnitUnknown: (text: string) => `“${text}” no es una unidad registrada ni compatible.`,
    enterExpression: "Escribe una expresión.",
    unitDoesNotFit: (unit: string) => `“${unit}” no es compatible; se muestra el valor en base SI.`,
    speedExampleReady: "Ejemplo de velocidad listo: distancia ÷ tiempo.",
    pressureExampleReady: "Ejemplo de presión listo: fuerza ÷ área.",
    chooseSampleToStart: "Elige un cálculo de ejemplo para empezar.",
    savedItemLoaded: "Elemento guardado cargado.",
    couldNotCopyCalculation: "No se pudo copiar este cálculo.",
    expressionPlaceholder: "Ejemplo: 1kΩ × 1mA",
    deleteKey: "Eliminar", caretLeft: "Mover el cursor a la izquierda", caretRight: "Mover el cursor a la derecha",
    clearAllKey: "Borrar todo",
    skip: "Omitir",
    getStarted: "Comenzar",
    next: "Siguiente",
    constantSaved: (symbol: string) => `Constante ${symbol} guardada.`,
    historySaveFailed: "Se calculó, pero no se pudo guardar el historial en este dispositivo.",
    expressionCalculationFailed: "No se pudo calcular esta expresión.",
    baseInput: "Introducir en otra base",
    decimalForm: "Decimal", significantForm: "Cifras significativas", significantFormShort: "Cifras sig.", exactForm: "Exacto", scientificForm: "Notación científica",
    sampleConfirmTitle: "¿Cargar un ejemplo?",
    sampleConfirmMessage: "Se reemplazará la expresión que has escrito.",
    sampleConfirmButton: "Cargar",
    incompleteHint: "Sigue escribiendo: el resultado aparece en cuanto la expresión esté completa.",
    lineFailed: "No se puede calcular", deleteLine: (r: string) => `Eliminar ${r}`, lineDeleted: (r: string) => `${r} eliminada.`, undo: "Deshacer", allDeleted: "Se eliminaron todos los cálculos.", deleteAllTitle: "¿Eliminar todos los cálculos?", deleteAllMessage: (n: number) => `Líneas que se eliminarán: ${n}. Las constantes guardadas se conservan.`, deleteAllConfirm: "Eliminar todo", olderLines: "Mostrar líneas anteriores", newLine: "Línea nueva",
    insertLine: (r: string) => `Insertar ${r} en la expresión`,
    defineHint: "Define una constante: después la usas como 12V / R",
  },
  "pt-BR": {
    pickUnit: "Escolha uma unidade registrada", speedTitle: "Distância, tempo e velocidade", speedFormula: "Velocidade = distância ÷ tempo     Distância = velocidade × tempo", findSpeed: "Calcular velocidade", findDistance: "Calcular distância", findTime: "Calcular tempo", unitSearch: "Buscar unidades, nomes ou categorias", copied: "Cálculo copiado", copy: "Copiar", unitDetails: "Detalhes da unidade", siConversion: "Conversão SI", commonUse: "Uso comum", close: "Fechar", advancedMath: "Matemática avançada", insertUnitTitle: "Buscar uma unidade para inserir", saveTemplate: "Salvar", samples: "Exemplos", keyboardKey: "Teclado", outputUnit: "Unidade de exibição", registered: "Registrada", supported: "Compatível, não listada", unknown: "Unidade inválida", unknownHint: "Verifique o símbolo ou escolha um candidato abaixo.", use: "Usar", noUnit: "Base SI", compatible: "Compatível com este resultado", allCandidates: "Candidatos mais próximos", hintComplete: "Concluir", more: "Mais", showAs: "Exibir como", aliasNote: "igual a", noSearchResults: "Nenhuma unidade corresponde a esta busca.", noSearchResultsHint: "Tente outro símbolo, nome ou categoria.", noCompatibleUnits: "Nenhuma unidade com nome corresponde a este resultado.", noCompatibleUnitsHint: "A forma SI acima é a única maneira de lê-lo.",
    cannotConvertUnit: "Não foi possível converter para esta unidade.",
    unresolvedUnitSuggestion: (text: string, canonical: string) => `“${text}” não é uma unidade válida. Você quis dizer ${canonical}?`,
    unresolvedUnitUnknown: (text: string) => `“${text}” não é uma unidade registrada nem compatível.`,
    enterExpression: "Digite uma expressão.",
    unitDoesNotFit: (unit: string) => `“${unit}” não é compatível — exibindo o valor em base SI.`,
    speedExampleReady: "Exemplo de velocidade pronto: distância ÷ tempo.",
    pressureExampleReady: "Exemplo de pressão pronto: força ÷ área.",
    chooseSampleToStart: "Escolha um cálculo de exemplo para começar.",
    savedItemLoaded: "Item salvo carregado.",
    couldNotCopyCalculation: "Não foi possível copiar este cálculo.",
    expressionPlaceholder: "Exemplo: 1kΩ × 1mA",
    deleteKey: "Excluir", caretLeft: "Mover o cursor para a esquerda", caretRight: "Mover o cursor para a direita",
    clearAllKey: "Limpar tudo",
    skip: "Pular",
    getStarted: "Começar",
    next: "Próximo",
    constantSaved: (symbol: string) => `Constante ${symbol} salva.`,
    historySaveFailed: "Calculado, mas não foi possível salvar o item no histórico deste dispositivo.",
    expressionCalculationFailed: "Não foi possível calcular esta expressão.",
    baseInput: "Inserir em outra base",
    decimalForm: "Decimal", significantForm: "Algarismos significativos", significantFormShort: "Alg. sig.", exactForm: "Exato", scientificForm: "Notação científica",
    sampleConfirmTitle: "Carregar um exemplo?",
    sampleConfirmMessage: "A expressão que você digitou será substituída.",
    sampleConfirmButton: "Carregar",
    incompleteHint: "Continue digitando: o resultado aparece assim que a expressão estiver completa.",
    lineFailed: "Não é possível calcular", deleteLine: (r: string) => `Excluir ${r}`, lineDeleted: (r: string) => `${r} excluída.`, undo: "Desfazer", allDeleted: "Todos os cálculos foram excluídos.", deleteAllTitle: "Excluir todos os cálculos?", deleteAllMessage: (n: number) => `Linhas que serão excluídas: ${n}. As constantes salvas são mantidas.`, deleteAllConfirm: "Excluir tudo", olderLines: "Mostrar linhas anteriores", newLine: "Nova linha",
    insertLine: (r: string) => `Inserir ${r} na expressão`,
    defineHint: "Defina uma constante: depois é só usar como 12V / R",
  },
  de: {
    pickUnit: "Registrierte Einheit wählen", speedTitle: "Strecke, Zeit & Geschwindigkeit", speedFormula: "Geschwindigkeit = Strecke ÷ Zeit     Strecke = Geschwindigkeit × Zeit", findSpeed: "Geschwindigkeit berechnen", findDistance: "Strecke berechnen", findTime: "Zeit berechnen", unitSearch: "Einheiten, Namen oder Kategorien suchen", copied: "Berechnung kopiert", copy: "Kopieren", unitDetails: "Details zur Einheit", siConversion: "SI-Umrechnung", commonUse: "Typische Verwendung", close: "Schließen", advancedMath: "Erweiterte Mathematik", insertUnitTitle: "Einheit suchen und einfügen", saveTemplate: "Speichern", samples: "Beispiele", keyboardKey: "Tastatur", outputUnit: "Anzeigeeinheit", registered: "Registriert", supported: "Unterstützt, nicht gelistet", unknown: "Keine gültige Einheit", unknownHint: "Prüfe das Symbol oder wähle unten einen Vorschlag.", use: "Verwenden", noUnit: "SI-Basis", compatible: "Passt zu diesem Ergebnis", allCandidates: "Nächste Vorschläge", hintComplete: "Fertig", more: "Mehr", showAs: "Anzeigen als", aliasNote: "entspricht", noSearchResults: "Keine Einheit passt zu dieser Suche.", noSearchResultsHint: "Versuche ein anderes Symbol, einen anderen Namen oder eine andere Kategorie.", noCompatibleUnits: "Zu diesem Ergebnis passt keine benannte Einheit.", noCompatibleUnitsHint: "Die SI-Schreibweise oben ist die einzige Lesart.",
    cannotConvertUnit: "Umrechnung in diese Einheit nicht möglich.",
    unresolvedUnitSuggestion: (text: string, canonical: string) => `„${text}“ ist keine gültige Einheit. Meintest du ${canonical}?`,
    unresolvedUnitUnknown: (text: string) => `„${text}“ ist keine registrierte oder unterstützte Einheit.`,
    enterExpression: "Gib einen Ausdruck ein.",
    unitDoesNotFit: (unit: string) => `„${unit}“ passt nicht – es wird der SI-Basiswert angezeigt.`,
    speedExampleReady: "Geschwindigkeitsbeispiel bereit: Strecke ÷ Zeit.",
    pressureExampleReady: "Druckbeispiel bereit: Kraft ÷ Fläche.",
    chooseSampleToStart: "Wähle eine Beispielberechnung, um zu starten.",
    savedItemLoaded: "Gespeicherter Eintrag geladen.",
    couldNotCopyCalculation: "Diese Berechnung konnte nicht kopiert werden.",
    expressionPlaceholder: "Beispiel: 1kΩ × 1mA",
    deleteKey: "Rücktaste", caretLeft: "Cursor nach links", caretRight: "Cursor nach rechts",
    clearAllKey: "Alles löschen",
    skip: "Überspringen",
    getStarted: "Loslegen",
    next: "Weiter",
    constantSaved: (symbol: string) => `Konstante ${symbol} gespeichert.`,
    historySaveFailed: "Berechnet, aber der Verlaufseintrag konnte auf diesem Gerät nicht gespeichert werden.",
    expressionCalculationFailed: "Dieser Ausdruck konnte nicht berechnet werden.",
    baseInput: "Eingabe im Zahlensystem",
    decimalForm: "Dezimal", significantForm: "Signifikante Stellen", significantFormShort: "Sig. Stellen", exactForm: "Exakt", scientificForm: "Wissenschaftliche Notation",
    sampleConfirmTitle: "Beispiel laden?",
    sampleConfirmMessage: "Der eingegebene Ausdruck wird ersetzt.",
    sampleConfirmButton: "Laden",
    incompleteHint: "Tippe weiter – das Ergebnis erscheint, sobald der Ausdruck vollständig ist.",
    lineFailed: "Nicht berechenbar", deleteLine: (r: string) => `${r} löschen`, lineDeleted: (r: string) => `${r} gelöscht.`, undo: "Rückgängig", allDeleted: "Alle Berechnungen gelöscht.", deleteAllTitle: "Alle Berechnungen löschen?", deleteAllMessage: (n: number) => `Zu löschende Zeilen: ${n}. Gespeicherte Konstanten bleiben erhalten.`, deleteAllConfirm: "Alle löschen", olderLines: "Frühere Zeilen anzeigen", newLine: "Neue Zeile",
    insertLine: (r: string) => `${r} in den Ausdruck einfügen`,
    defineHint: "Konstante definieren – danach als 12V / R nutzen",
  },
  fr: {
    pickUnit: "Choisir une unité enregistrée", speedTitle: "Distance, temps et vitesse", speedFormula: "Vitesse = distance ÷ temps     Distance = vitesse × temps", findSpeed: "Calculer la vitesse", findDistance: "Calculer la distance", findTime: "Calculer le temps", unitSearch: "Rechercher des unités, des noms ou des catégories", copied: "Calcul copié", copy: "Copier", unitDetails: "Détails de l'unité", siConversion: "Conversion SI", commonUse: "Usage courant", close: "Fermer", advancedMath: "Mathématiques avancées", insertUnitTitle: "Rechercher une unité à insérer", saveTemplate: "Enregistrer", samples: "Exemples", keyboardKey: "Clavier", outputUnit: "Unité affichée", registered: "Enregistrée", supported: "Prise en charge, non listée", unknown: "Unité non valide", unknownHint: "Vérifiez le symbole ou choisissez un candidat ci-dessous.", use: "Utiliser", noUnit: "Base SI", compatible: "Compatible avec ce résultat", allCandidates: "Candidats les plus proches", hintComplete: "Terminer", more: "Plus", showAs: "Afficher en", aliasNote: "identique à", noSearchResults: "Aucune unité ne correspond à cette recherche.", noSearchResultsHint: "Essayez un autre symbole, nom ou catégorie.", noCompatibleUnits: "Aucune unité nommée ne correspond à ce résultat.", noCompatibleUnitsHint: "L'écriture SI ci-dessus est la seule lecture possible.",
    cannotConvertUnit: "Impossible de convertir vers cette unité.",
    unresolvedUnitSuggestion: (text: string, canonical: string) => `« ${text} » n'est pas une unité valide. Vouliez-vous dire ${canonical} ?`,
    unresolvedUnitUnknown: (text: string) => `« ${text} » n'est pas une unité enregistrée ou prise en charge.`,
    enterExpression: "Saisissez une expression.",
    unitDoesNotFit: (unit: string) => `« ${unit} » ne convient pas : affichage de la valeur en base SI.`,
    speedExampleReady: "Exemple de vitesse prêt : distance ÷ temps.",
    pressureExampleReady: "Exemple de pression prêt : force ÷ surface.",
    chooseSampleToStart: "Choisissez un calcul d'exemple pour commencer.",
    savedItemLoaded: "Élément enregistré chargé.",
    couldNotCopyCalculation: "Impossible de copier ce calcul.",
    expressionPlaceholder: "Exemple : 1kΩ × 1mA",
    deleteKey: "Supprimer", caretLeft: "Déplacer le curseur vers la gauche", caretRight: "Déplacer le curseur vers la droite",
    clearAllKey: "Tout effacer",
    skip: "Passer",
    getStarted: "Commencer",
    next: "Suivant",
    constantSaved: (symbol: string) => `Constante ${symbol} enregistrée.`,
    historySaveFailed: "Calcul effectué, mais l'entrée n'a pas pu être enregistrée dans l'historique sur cet appareil.",
    expressionCalculationFailed: "Impossible de calculer cette expression.",
    baseInput: "Saisie dans une base",
    decimalForm: "Décimal", significantForm: "Chiffres significatifs", significantFormShort: "Chiffres sig.", exactForm: "Exact", scientificForm: "Notation scientifique",
    sampleConfirmTitle: "Charger un exemple ?",
    sampleConfirmMessage: "L'expression que vous avez saisie sera remplacée.",
    sampleConfirmButton: "Charger",
    incompleteHint: "Continuez à saisir : le résultat apparaît dès que l'expression est complète.",
    lineFailed: "Calcul impossible", deleteLine: (r: string) => `Supprimer ${r}`, lineDeleted: (r: string) => `${r} supprimée.`, undo: "Annuler", allDeleted: "Tous les calculs ont été supprimés.", deleteAllTitle: "Supprimer tous les calculs ?", deleteAllMessage: (n: number) => `Lignes à supprimer : ${n}. Les constantes enregistrées sont conservées.`, deleteAllConfirm: "Tout supprimer", olderLines: "Afficher les lignes précédentes", newLine: "Nouvelle ligne",
    insertLine: (r: string) => `Insérer ${r} dans l'expression`,
    defineHint: "Définissez une constante : ensuite utilisez-la comme 12V / R",
  },
};

// オンボーディングの3スライド。EN_COPYと同様に英語を正としたRecordで持ち、言語追加時のキー漏れを型エラーで検出する。
type OnboardingSlide = { title: string; body: string; example: string };
const ONBOARDING_SLIDES: Record<AppLanguage, OnboardingSlide[]> = {
  en: [
    { title: "Calculation with units", body: "Write quantities with their units; conversions are part of the calculation. The answer appears beside the expression as you type, and = confirms it. Confirmed lines are numbered, so a later expression can refer to #1.", example: "1kΩ × 1mA = 1 V" },
    { title: "Dimensional checking", body: "Quantities of different dimensions, such as length and mass, are not added; the reason is shown instead. Unrecognized units appear in red, and tapping one lists possible corrections.", example: "3m + 2kg" },
    { title: "Units of the answer", body: "The unit is chosen to keep the number easy to read. To change it, tap the unit of the answer and select another. Worked formulas are collected in the Library tab.", example: "12V / 4.7kΩ = 2.55319 mA" },
  ],
  ja: [
    { title: "単位を含む式の計算", body: "数値に単位を付けたまま式を書くと、換算を含めて計算します。答えは入力中から式の右に表示され、= で確定します。確定した行には番号が付き、後の式から #1 のように参照できます。", example: "1kΩ × 1mA = 1 V" },
    { title: "次元の検査", body: "長さと質量のように次元の異なる量は、足し引きせずに理由を表示します。登録のない単位は赤く表示され、タップすると修正候補が並びます。", example: "3m + 2kg" },
    { title: "答えの単位", body: "答えの単位は、数値が読みやすい桁になるように選ばれます。答えの単位をタップすると、別の単位を選べます。手順付きの公式は「ライブラリ」タブに収録しています。", example: "12V / 4.7kΩ = 2.55319 mA" },
  ],
  es: [
    { title: "Cálculo con unidades", body: "Escribe las magnitudes con sus unidades; las conversiones forman parte del cálculo. La respuesta aparece junto a la expresión mientras escribes y se confirma con =. Las líneas confirmadas se numeran, de modo que otra expresión puede remitir a #1.", example: "1kΩ × 1mA = 1 V" },
    { title: "Comprobación dimensional", body: "Las magnitudes de distinta dimensión, como longitud y masa, no se suman; en su lugar se indica el motivo. Las unidades no reconocidas aparecen en rojo y, al tocarlas, se muestran posibles correcciones.", example: "3m + 2kg" },
    { title: "Unidad de la respuesta", body: "La unidad se elige para que el número sea fácil de leer. Para cambiarla, toca la unidad de la respuesta y selecciona otra. Las fórmulas desarrolladas están en la pestaña Biblioteca.", example: "12V / 4.7kΩ = 2,55319 mA" },
  ],
  "pt-BR": [
    { title: "Cálculo com unidades", body: "Escreva as grandezas com suas unidades; as conversões fazem parte do cálculo. A resposta aparece ao lado da expressão enquanto você digita e é confirmada com =. As linhas confirmadas são numeradas, e uma expressão posterior pode usar #1.", example: "1kΩ × 1mA = 1 V" },
    { title: "Verificação dimensional", body: "Grandezas de dimensões diferentes, como comprimento e massa, não são somadas; o motivo é exibido. Unidades não reconhecidas aparecem em vermelho e, ao tocar nelas, surgem possíveis correções.", example: "3m + 2kg" },
    { title: "Unidade da resposta", body: "A unidade é escolhida para manter o número fácil de ler. Para mudá-la, toque na unidade da resposta e selecione outra. As fórmulas resolvidas passo a passo estão na aba Biblioteca.", example: "12V / 4.7kΩ = 2,55319 mA" },
  ],
  de: [
    { title: "Rechnen mit Einheiten", body: "Größen werden mit ihren Einheiten eingegeben; Umrechnungen sind Teil der Rechnung. Das Ergebnis steht schon bei der Eingabe neben dem Ausdruck und wird mit = bestätigt. Bestätigte Zeilen sind nummeriert, sodass spätere Ausdrücke auf #1 verweisen können.", example: "1kΩ × 1mA = 1 V" },
    { title: "Prüfung der Dimensionen", body: "Größen verschiedener Dimension, etwa Länge und Masse, werden nicht addiert; stattdessen wird der Grund angezeigt. Unbekannte Einheiten erscheinen rot, und beim Antippen werden mögliche Korrekturen angeboten.", example: "3m + 2kg" },
    { title: "Einheit des Ergebnisses", body: "Die Einheit wird so gewählt, dass die Zahl gut lesbar bleibt. Zum Ändern die Einheit des Ergebnisses antippen und eine andere auswählen. Formeln mit Rechenschritten enthält der Tab Bibliothek.", example: "12V / 4.7kΩ = 2,55319 mA" },
  ],
  fr: [
    { title: "Calcul avec unités", body: "Les grandeurs s'écrivent avec leurs unités ; les conversions font partie du calcul. Le résultat s'affiche à côté de l'expression pendant la saisie et se valide avec =. Les lignes validées sont numérotées : une expression ultérieure peut faire référence à #1.", example: "1kΩ × 1mA = 1 V" },
    { title: "Contrôle des dimensions", body: "Des grandeurs de dimensions différentes, comme une longueur et une masse, ne sont pas additionnées ; le motif est indiqué. Les unités non reconnues apparaissent en rouge et, au toucher, des corrections sont proposées.", example: "3m + 2kg" },
    { title: "Unité du résultat", body: "L'unité est choisie pour que le nombre reste facile à lire. Pour la changer, touchez l'unité du résultat et sélectionnez-en une autre. Les formules détaillées se trouvent dans l'onglet Bibliothèque.", example: "12V / 4.7kΩ = 2,55319 mA" },
  ],
};

export default function CalculatorScreen() {
  const router = useRouter();
  const colors = useColors();
  // 端末の文字サイズ・表示サイズの設定に合わせて、文字の拡大率に上限を掛け、行の高さを詰める。
  // この画面だけ縦スクロールで逃がせない（キーパッドを常に画面内に置く）ため。
  const { fontScale, height: windowHeight } = useWindowDimensions();
  // **バナー広告のぶんを引いてから段階を選ぶ。** 無料ユーザーの画面は常に50dp低いので、引かないと
  // 同じ640dpの端末でも「余裕のある段階」の寸法が使われ、結果カードだけが先に潰れる。
  // Webではバナーが出ないため、Playwrightの実測値はこの50dpを含まない（lib/calculator-layout.ts）。
  const { isBannerVisible } = useAds();
  // PC の幅では、計算ボックスの右にキーパッドを並べる。
  const isWide = useIsWideWeb();
  const googlePlayBar = useGooglePlayBar();
  const topBarHeight = isBannerVisible ? CALCULATOR_BANNER_HEIGHT : googlePlayBar.isVisible ? GOOGLE_PLAY_BAR_HEIGHT : 0;
  const layout = useMemo(
    () => resolveCalculatorLayout({ bannerHeight: topBarHeight, fontScale, height: windowHeight, sideBySide: isWide }),
    [fontScale, isWide, topBarHeight, windowHeight],
  );
  const { completeOnboarding, expressionTextSize, hasSeenOnboarding, isReady, language, locale, measuringStandard, resultDigits, t, unitGroupLabel, unitSystem } = useGlobalSettings();
  const textMetrics = CALCULATOR_TEXT_METRICS[expressionTextSize];
  const styles = useMemo(() => createStyles(colors, layout, textMetrics), [colors, layout, textMetrics]);
  // **下から出るシートは画面の下端まで届くので、ナビゲーションバーのぶんを自分で避ける。**
  // 画面本体は ScreenContainer と タブバー（app/(tabs)/_layout.tsx）が下端を見ているが、
  // Modal はそのどちらの外に出るので固定の paddingBottom だけだと Android の3ボタン
  // ナビゲーションバーに最下段が潜る（数学シートの π・e が半分隠れると実機で報告された）。
  const insets = useSafeAreaInsets();
  // **シートは OS のキーボードからも自分で逃げる。** Modal は Android の adjustResize が効く
  // ウィンドウの外に出るので、キーボードが出てもシートは下端に貼り付いたままで、単位ピッカーの
  // 検索欄がキーボードの裏に隠れる（実機で報告）。寸法の決め方は lib/sheet-layout.ts の純関数
  // （resolveSheetKeyboardLayout）に置いてあり、**定数の編集シートも同じものを通す**——画面ごとに
  // 書くと必ずどこかが旧いままになる。理由と過去に踏んだ穴はそちらのコメントにまとめてある。
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const sheetStyle = useMemo(
    () => [styles.compactSheet, resolveSheetKeyboardLayout(keyboardHeight, windowHeight, insets.bottom)],
    [insets.bottom, keyboardHeight, styles.compactSheet, windowHeight],
  );
  const { quick, presetExpression, presetUnit } = useLocalSearchParams<{ quick?: string | string[]; presetExpression?: string | string[]; presetUnit?: string | string[] }>();
  const { constants, history, favoriteUnits, upsertConstant, removeConstant, addHistoryEntry, changeHistory, restoreSheet, isLoading: isHistoryLoading, customUnits } = useCalculatorStore();
  const { isPro } = usePro();
  const [onboardingStep, setOnboardingStep] = useState(0);
  // 起動時の初期式は「固定のサンプル」ではなく「最後に計算した式」にしてほしいという要望に対応する
  // ため、ここでは空欄で始め、履歴の読み込みが終わった時点で下のuseEffectがhistory[0]を反映する
  // （履歴が無ければ空欄のまま。入力例はexpressionPlaceholderで見せているので初見でも迷わない）。
  const [expression, setExpression] = useState("");
  // キャレット（テキスト選択範囲）を追跡し、単位チップ・キーパッドの入力先を「末尾」ではなく
  // 「今カーソルがある位置」にするために使う。pendingSelection はプログラムから挿入した直後だけ
  // OSのキーボードの受け口（HiddenExpressionInput）のキャレットを合わせるための値。
  const [selection, setSelection] = useState<{ start: number; end: number }>({ start: expression.length, end: expression.length });
  const [pendingSelection, setPendingSelection] = useState<{ start: number; end: number } | null>(null);
  const [targetUnit, setTargetUnit] = useState(DEFAULT_TARGET_UNIT);
  // 計算結果は式から導出する（= を押さなくてもリアルタイムに出す）。stateで持つと、
  // 式を書き換えたのに前の結果が残る／= を押すまで何も出ない、という2つの状態を抱えることになる。
  // = は「履歴に残す・定数を保存する・エラーを出す」確定操作の方に専念させる。
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [inputGroupId, setInputGroupId] = useState("length");
  // null は「まだ自分で選んでいない」。既定のタブは言語ごとの関連度順（lib/locale-relevance.ts）の
  // 先頭にするので、"basic" のような固定値を初期値に持たせない。
  const [sampleCategory, setSampleCategory] = useState<string | null>(null);
  const [showSamples, setShowSamples] = useState(false);
  // サンプルは式を丸ごと置き換える破壊的な操作なので、入力中の式があるときだけ確認する。
  // シートを閉じてから出すことで、ConfirmDialogがモーダルの中に重ならないようにする。
  const [pendingSample, setPendingSample] = useState<SampleCalculation | null>(null);
  const [showUnitPicker, setShowUnitPicker] = useState(false);
  // f(x) キーで開く数学関数のチップ列。以前はモーダルのシートだったが、計算ノートのキーパッドと同じ
  // 「キーの並びの中に開く横スクロールの列」にそろえた（1回の操作で挿せて、押したあと閉じる手間も無い）。
  // 式キーボードで開いているパネル。既定は「単位」（この電卓の主用途）。未対応単位を赤字でタップして
  // 修正候補を出すときは、別のパネルを開いていても「単位」へ切り替える（候補はそこにしか出ない）。
  // 低い端末では既定で畳む。単位パネルは接頭語キー行＋レールで約70dp使い、そこが
  // そのまま結果カードの表示域になる（「単位」を押せば従来どおり開く）。
  const [keyboardTool, setKeyboardTool] = useState<KeyboardTool | null>(layout.keyboardPanelOpenByDefault ? "units" : null);
  // 単位シートの用途。display＝結果の表示単位を選ぶ（結果カードの「他 ›」）、insert＝式へ挿す単位を
  // 検索する（単位パレットのカテゴリ行の「検索」）。選んだときに呼ぶ先が違うだけで、中身は同じシート。
  const [unitPickerMode, setUnitPickerMode] = useState<"display" | "insert">("display");
  // 結果カードの大きい数値をどの基数で描くか（表示モード）。永続化しない。
  const [activeBase, setActiveBase] = useState<NumberBase>(10);
  // 小数 ⇔ 厳密値（分数・π・√）の切り替え。厳密な形を出せない値のときは exactValue が null に
  // なり、この state に関係なく小数を出す。state 自体は残しておく（同じ種類の計算を続けるとき、
  // 途中で値が整数になっただけで設定が戻ってしまうのを避けるため。activeBase と同じ扱い）。
  const [valueForm, setValueForm] = useState<ValueForm>("decimal");
  // 式が空のときだけ有効になる、進数の桁を直接打ち込むモード。nullなら通常の電卓。
  // 永続化しない（画面を開くたびリセットしてよい）。
  const [baseInputMode, setBaseInputMode] = useState<NumberBase | null>(null);
  const [unitInfoSymbol, setUnitInfoSymbol] = useState<string | null>(null);
  const [unitSearch, setUnitSearch] = useState("");
  const [recentUnits, setRecentUnits] = useState<string[]>([]);
  const [fixSelection, setFixSelection] = useState<{ start: number; end: number; text: string } | null>(null);
  // 接頭語キーで入れた1文字を「まだ単位を選んでいる途中」として覚えておく。**この意図は式の
  // 見た目からは復元できない**: `m` は単体でメートルとして解決できるので、状態を持たないと
  // 単位の差し替え（`5m` → cm・km…）の経路に入り、mA・mV・ms が候補から消える
  // （CodeRabbitが#59で🟡として検出。`G` も標準重力として解決するので同じ穴だった）。
  const [prefixEntry, setPrefixEntry] = useState<{ start: number; end: number; prefix: string } | null>(null);
  // OSのキーボードが今出ているか（隠しTextInputにフォーカスがあるか）。編集キー行の
  // キーボードキーの点灯と、押したときにどちらへ倒すか（出す／閉じる）を決めるために持つ。
  const [isKeyboardInputActive, setIsKeyboardInputActive] = useState(false);
  // 式の右に出す答えの状態（lib/calculator-answer.ts）。
  const [answerMark, setAnswerMark] = useState<AnswerMark | null>(null);
  const answerMode = resolveAnswerMode(answerMark, expression);
  // 編集中の行。null（または消えた行）は、いちばん下の新しい行。`expression` はいつもこの行の文字。
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIndex = activeId === null ? -1 : history.findIndex((entry) => entry.id === activeId);
  const activeEntry: SavedCalculation | undefined = history[activeIndex];
  // 上の行を編集している間の、新しい行の書きかけ。
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  // 並べる行数。古い行は「前の行を表示」で足す（全件を毎回描くと、打鍵のたびに重くなる）。
  const [lineLimit, setLineLimit] = useState(TAPE_LINE_LIMIT);
  const [unitMenu, setUnitMenu] = useState<UnitMenu | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  // 行の削除の取り消し。案内の文（notice）が出ている間だけ使える。
  const [undo, setUndo] = useState<{ message: string; snapshot: SheetSnapshot } | null>(null);
  const unitSearchRef = useRef<TextInput>(null);
  // 式のOSキーボード受け口（画面には出ない1×1のTextInput）。表示欄をタップしたときに
  // フォーカスを移すためだけに持つ。
  const expressionInputRef = useRef<TextInput>(null);
  const sheetScrollRef = useRef<ScrollView>(null);
  // 編集中の行が枠の外に出ないように送るための、位置と大きさ。
  const sheetViewportRef = useRef({ height: 0, offset: 0 });
  const activeLineBoxRef = useRef({ height: 0, y: 0 });
  const revealActiveLine = useCallback(() => {
    const { height, offset } = sheetViewportRef.current;
    const { height: lineHeight, y } = activeLineBoxRef.current;
    if (!height || !lineHeight) return;
    const target = y < offset || lineHeight > height ? y : y + lineHeight > offset + height ? y + lineHeight - height : offset;
    if (target !== offset) sheetScrollRef.current?.scrollTo({ y: target, animated: false });
  }, []);
  // quick / presetExpression / presetUnit はルートパラメータなので画面に残り続ける。
  // これらを見ているエフェクトは language も参照しているため、言語を切り替えると再実行され、
  // 入力途中の式・表示単位をもう一度上書きして結果まで消してしまう。適用済みの値を覚えて
  // おき、同じ値には一度だけ反応するようにする。
  // 使い終わったパラメータを router.setParams で消す手もあるが、初回レンダーでこのエフェクトが
  // 走る時点ではルートのナビゲータがまだマウントされておらず、
  // "Attempted to navigate before mounting the Root Layout component" で画面が真っ白になる
  // （クイックアクションから起動する経路そのものが壊れる）。実際にブラウザで再現して確認済み。
  const appliedQuickRef = useRef<string | null>(null);
  const appliedPresetRef = useRef<string | null>(null);
  // 起動時の履歴復元用。initialExpressionRef はマウント時の expression の値（常に""）を
  // 一度だけ捕まえておく（useRefの初期値は最初のレンダーでしか使われないため、以後 expression が
  // 変わっても書き換わらない）。履歴の読み込み完了後、このrefの値と現在の expression を比較して
  // 「その間に何も変わっていない＝ユーザーはまだ何も打っていない」ときだけ履歴を反映する
  // （判定ロジック自体は resolveStartupExpression に切り出し、tests/ でユニットテスト済み）。
  const initialExpressionRef = useRef(expression);
  const appliedStartupHistoryRef = useRef(false);

  // 結果が更新された瞬間・単位を切り替えた瞬間に軽く跳ねさせ、次元不整合時は横に揺らして知らせる。
  const resultOpacity = useSharedValue(1);
  const resultScale = useSharedValue(1);
  const errorShake = useSharedValue(0);
  const resultAnimatedStyle = useAnimatedStyle(() => ({
    opacity: resultOpacity.value,
    transform: [{ scale: resultScale.value }],
  }));
  const errorAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: errorShake.value }],
  }));
  // Reanimatedのshared valueはレンダー外での代入が正規の使い方だが、
  // React Compilerのeslintルールは通常のstateと区別できず誤検知するため個別に無効化する。
  const playResultReveal = useCallback(() => {
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
    resultOpacity.value = 0;
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
    resultScale.value = 0.94;
    resultOpacity.value = withTiming(1, { duration: 220 });
    resultScale.value = withSpring(1, { damping: 14, mass: 0.6, stiffness: 180 });
  }, [resultOpacity, resultScale]);
  const playResultPulse = useCallback(() => {
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
    resultScale.value = withSequence(withTiming(1.04, { duration: 90 }), withSpring(1, { damping: 12, mass: 0.6, stiffness: 200 }));
  }, [resultScale]);
  const playErrorShake = useCallback(() => {
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
    errorShake.value = withSequence(
      withTiming(-6, { duration: 45 }),
      withTiming(6, { duration: 45 }),
      withTiming(-4, { duration: 45 }),
      withTiming(4, { duration: 45 }),
      withTiming(0, { duration: 45 }),
    );
  }, [errorShake]);

  // シンプル/上級の表示モード設定は廃止し、常に上級モード相当（角度・科学単位・数学関数を表示）で動作する。
  const isAdvancedMode = true;
  const includeUnit = useCallback(
    (group: UnitGroup, unitOption: UnitOption) => isUnitGroupVisible(group, isAdvancedMode) && isUnitVisible(unitOption, isAdvancedMode),
    [isAdvancedMode],
  );
  /** そのカテゴリの単位を、地域優先順のうえで現在の表示モードに合わせて絞り込む。 */
  const visibleGroupUnits = useCallback(
    (group: UnitGroup) => getGroupUnitsForSystem(group, unitSystem).filter((unitOption) => includeUnit(group, unitOption)),
    [includeUnit, unitSystem],
  );
  const visibleInputGroups = useMemo(() => UNIT_GROUPS.filter((group) => isUnitGroupVisible(group, isAdvancedMode)), [isAdvancedMode]);
  const selectedInputGroup = visibleInputGroups.find((group) => group.id === inputGroupId) ?? visibleInputGroups[0] ?? UNIT_GROUPS[0];
  const selectedInputUnits = useMemo(() => visibleGroupUnits(selectedInputGroup), [selectedInputGroup, visibleGroupUnits]);
  const searchSuggestions = useMemo(() => getUnitSuggestions(unitSearch, { system: unitSystem, limit: 24, includeUnit }), [includeUnit, unitSearch, unitSystem]);
  // サンプルの並びは言語ごとのターゲット層に合わせて関連度順にする
  // （docs/target-users-by-locale-2026-09.md 第1節。判断は lib/locale-relevance.ts の純関数側）。
  // 元の SAMPLE_CATEGORIES / SAMPLE_CALCULATIONS の配列順は言語に依らない正順のまま保つ。
  const visibleSampleCategories = useMemo(
    () => orderSampleCategoriesForLanguage(SAMPLE_CATEGORIES.filter((category) => isSampleCategoryVisible(category.id, isAdvancedMode)), language),
    [isAdvancedMode, language],
  );
  const activeSampleCategory = sampleCategory ?? visibleSampleCategories[0]?.id ?? "basic";
  const visibleSamples = useMemo(
    () => orderSamplesForLanguage(SAMPLE_CALCULATIONS.filter((sample) => sample.category === activeSampleCategory && isSampleCategoryVisible(sample.category, isAdvancedMode)), language),
    [activeSampleCategory, isAdvancedMode, language],
  );
  // 「いま電卓に入っているのはどのサンプルか」。シートを開いたときに自分がどれを読み込んだのか
  // 分からなくなるので、式が完全一致するカードだけを光らせる（1文字でも編集したら消える＝
  // 「サンプルそのもの」であることの印になる）。**useMemo で包まないこと**——32件の文字列比較は
  // 打鍵ごとに走らせても安いうえ、返る値は id か null の primitive なので、
  // samplesSheet の依存に入れてもサンプル一覧が作り直されるのは一致が切り替わった瞬間だけで済む。
  const trimmedExpression = expression.trim();
  const activeSampleId = trimmedExpression ? (SAMPLE_CALCULATIONS.find((sample) => sample.expression === trimmedExpression)?.id ?? null) : null;
  // 「定数」パネルに π・e の後ろへ並べる名前＝**自分で定義した定数だけ**。
  // 過去の行（`#1`…）は計算ボックスの番号を押せば入るので、ここには並べない。
  const keyboardConstants = useMemo(() => constants.map((entry) => ({ symbol: entry.symbol, hint: entry.expression })), [constants]);
  // 「定数」パネルからそのまま定数を足す・直す。**以前は定数の編集口がライブラリタブの中にしか
  // 無く**、「電卓で使うものなのにどこで編集するのか分からない」と報告された。定数の名前が
  // 並んでいるまさにこの場所が直したいと思う場所なので、鉛筆チップで編集モードへ切り替える。
  const [isEditingConstants, setEditingConstants] = useState(false);
  // 編集シート。開閉・編集対象・セッション番号を分けて持つのは NotebookEditorSheet と同じ形で、
  // **セッション番号をシートの `key` にすると、開くたびにフォームが作り直されて前回の入力が
  // 残らない**（effect で props を state へ写す形にしなくて済む）。閉じるときは対象を消さない
  // ——消すとスライドアウトの最中に空のフォームが滑り落ちる。
  const [constantSheetVisible, setConstantSheetVisible] = useState(false);
  const [constantSheetSymbol, setConstantSheetSymbol] = useState<string | null>(null);
  const [constantSheetSession, setConstantSheetSession] = useState(0);
  const openConstantSheet = useCallback((symbol: string | null) => {
    setConstantSheetSymbol(symbol);
    setConstantSheetSession((current) => current + 1);
    setConstantSheetVisible(true);
  }, [setConstantSheetSymbol, setConstantSheetSession, setConstantSheetVisible]);
  const editingConstant = constantSheetSymbol ? constants.find((entry) => entry.symbol === constantSheetSymbol) : undefined;
  // **useMemo で包むこと。** ExpressionKeyboard は memo してあるので、毎レンダー新しい
  // オブジェクトを渡すとキーパッドのメモ化が丸ごと効かなくなる（打鍵ごとに20キーを作り直す）。
  const constantActions = useMemo(
    () => ({
      isEditing: isEditingConstants,
      onToggleEditing: () => setEditingConstants((current) => !current),
      onEdit: (symbol: string) => openConstantSheet(symbol),
      onCreate: () => openConstantSheet(null),
    }),
    // setState の関数は安定なので依存に入れても評価回数は変わらないが、**書かないと
    // React Compiler が「推論した依存と食い違う」としてこのコンポーネントの最適化を丸ごと
    // 飛ばす**（react-hooks/preserve-manual-memoization）。
    [isEditingConstants, openConstantSheet, setEditingConstants],
  );
  // 編集中の行から見える定数と行の参照。下の行は参照できない。
  const lineScopeId = activeEntry ? activeId : null;
  const availableConstants = useMemo(() => sheetScopeFor(history, constants, lineScopeId), [constants, history, lineScopeId]);
  // = を押す前でも計算できる入力ならその場で結果を出す。計算できない入力は「なぜ計算できないか」
  // （UnitError）も一緒に受け取り、次元不一致・使えない単位のような意味の誤りは結果カードの中で
  // リアルタイムに説明する（liveDiagnosis）。書きかけの式（"5cm +"・閉じ括弧待ち）で出る構文系の
  // エラーは isDiagnosableInputError が弾くので、打っている最中に赤くはならない。
  // 以前はエラーを全部握りつぶして「式を入力すると結果が出ます」を出していたため、このアプリの
  // 中核である次元チェックが = を押した人にしか見えなかった（2026-09のUX監査で判明）。
  const diagnosis = useMemo(() => diagnoseCalculatorInput(expression, availableConstants), [availableConstants, expression]);
  const result = diagnosis.quantity;
  const liveDiagnosis = useMemo(
    () => (diagnosis.error && isDiagnosableInputError(diagnosis.error) ? unitErrorMessage(diagnosis.error, language) ?? diagnosis.error.message : ""),
    [diagnosis, language],
  );
  const compatibleUnitGroups = useMemo(() => (result ? getCompatibleUnitGroups(result.dimension).filter((group) => isUnitGroupVisible(group, isAdvancedMode) && visibleUnits(getRegionalUnits(group, unitSystem), isAdvancedMode).length > 0) : []), [isAdvancedMode, result, unitSystem]);
  const unitInfo = useMemo(() => getUnitExplanation(unitInfoSymbol ?? ""), [unitInfoSymbol]);
  // 検索欄に打った文字列を**単位記号として**解釈するときは空白を落とす。日本語IMEは `kPa` を
  // `k Pa` のように空白入りで確定することがあり（実機で報告）、そのままだと登録済みの単位なのに
  // 「使えない単位」と出る。候補の一覧（getUnitSuggestions）は名前に空白を含む単位（"square meter"）
  // も引けるよう、空白ありの照合を残したまま空白なしでも照合する側で吸収している。
  const unitSearchSymbol = useMemo(() => unitSearch.replace(/\s+/g, ""), [unitSearch]);
  const searchedUnitRegistration = useMemo(() => getUnitRegistration(unitSearchSymbol), [unitSearchSymbol]);

  const identifiers = useMemo(() => availableConstants.map((item) => item.symbol), [availableConstants]);
  // 編集していない行の色分け用。
  const sheetIdentifiers = useMemo(() => sheetScopeFor(history, constants, null).map((item) => item.symbol), [constants, history]);
  const analysis = useMemo(() => analyzeExpression(expression, identifiers), [expression, identifiers]);
  // プレビュー行をキャレットの位置で切り分けたもの。selection をそのまま渡すことで、単位チップの
  // 挿入位置（selection.start を見る）と画面に出るキャレットが必ず同じ場所になる。
  const caretPreview = useMemo(
    () => buildCaretPreview(analysis.segments, selection.start, selection.end),
    [analysis.segments, selection.end, selection.start],
  );
  // 前後の順に丸めた選択範囲。`< >` の有効・無効の判定と、進数入力プレビューの描画が共有する。
  // 進数モードでも pressKey は選択範囲をまとめて置換・削除する（baseInputMode が絞るのは
  // 「どのキーを受け付けるか」だけ）ので、あちらでもキャレット1本ではなく帯で示す必要がある。
  const normalizedSelection = useMemo(
    () => normalizeSelection(expression.length, selection.start, selection.end),
    [expression.length, selection.end, selection.start],
  );
  // `< >` を端で無効にして、キャレットが先頭・末尾に着いていることを押す前に分かるようにする
  // （押しても何も起きないボタンにしない）。
  // **範囲選択中はどちらも無効にしない。** そのときの `< >` は1文字ぶんの移動ではなく
  // 「選択をどちらの端に畳むか」なので、端に接している選択でも押せば必ず状態が変わる
  // （末尾までを選んだ状態で `>` を無効にすると、選択を末尾へ畳む操作が消えてしまう）。
  const caretAtStart = !normalizedSelection.hasRange && normalizedSelection.start <= 0;
  const caretAtEnd = !normalizedSelection.hasRange && normalizedSelection.end >= expression.length;

  // 実際に表示へ使う単位。targetUnit（ユーザーが明示的に選んだ単位）はそのまま状態として持ち続け、
  // 結果の次元に合うときだけ使う。合わないとき・未選択のときは式中の単位→読みやすい接頭語→SI の順で
  // 自動的に決める（lib/display-unit.ts）。targetUnit を直接 convertQuantity に渡していた頃は、
  // 長さの計算で cm を選んだあと 255 や 1/3 を打つと「cmへ変換できません」の赤字が出て、
  // 進数チップまで消えていた。以降の表示・チップの点灯・比較表・履歴の保存はすべてこの値を見る。
  const expressionUnits = useMemo(() => analysis.segments.filter((segment) => segment.kind === "unit").map((segment) => segment.text), [analysis]);
  const displayUnit = useMemo(
    () => (result ? resolveDisplayUnit({ quantity: result, requestedUnit: targetUnit, expressionUnits, system: unitSystem, isAdvancedMode }).unit : targetUnit.trim()),
    [expressionUnits, isAdvancedMode, result, targetUnit, unitSystem],
  );
  /** 行の表示単位と、保存する結果の文字列。再計算した行にも画面と同じ決め方を使う。 */
  const describeLine: DescribeLine = useCallback((quantity, lineExpression, requestedUnit) => {
    void measuringStandard;
    const units = analyzeExpression(lineExpression, sheetIdentifiers).segments.filter((segment) => segment.kind === "unit").map((segment) => segment.text);
    const unit = resolveDisplayUnit({ quantity, requestedUnit, expressionUnits: units, system: unitSystem, isAdvancedMode }).unit;
    return { targetUnit: unit, resultText: formatQuantity(quantity, unit || undefined, locale, resultDigits) };
  }, [isAdvancedMode, locale, measuringStandard, resultDigits, sheetIdentifiers, unitSystem]);
  // 「この数値には何の単位を付けるべきか」が式から分かる場合の手掛かり。裸の数値を足し引きして
  // 次元不一致になっている式では、反対側の次元がそのまま答えになる（lib/unit-input.ts）。
  const requiredUnitGroup = useMemo(() => requiredUnitGroupFromError(diagnosis.error), [diagnosis.error]);
  // **履歴の全件（最大500件）は見ない。** 1件ごとに式を解析するので、実測で500件＝33ms
  // （この環境のnode。Hermesの実機ではその数倍）かかり、= を押すたびにその時間が描画に乗る。
  // レールに並ぶのは8件で、そこへ入るのは新しい方から数件だけなので、古い履歴まで走査しても
  // 並び順は変わらない（当たらなければプリセットの例が受ける）。
  const historyUnitExamples = useMemo(() => unitExamplesFromHistory(history.slice(0, HISTORY_UNIT_EXAMPLE_LIMIT)), [history]);
  // 単位パレット（カテゴリ行＋候補レール）。**計算ノートと同じフック・同じ部品**を使う
  // （hooks/use-unit-rail.ts と components/ui/unit-rail.tsx）。候補の出し方・置き換える範囲の
  // 決め方は全部そちらにあるので、この画面で増やした絞り込みはノートにもそのまま効く。
  // 進数入力モード中は式が生の桁なので止める（FF のような桁を単位として解析させない）。
  // 式の中の単位を押している間は、その単位を替える候補だけを出す。
  const pinnedUnit = useMemo(() => (unitMenu?.kind === "expression" && unitMenu.expression === expression ? unitMenu : null), [expression, unitMenu]);
  const unitRail = useUnitRail({
    analysis,
    enabled: baseInputMode === null,
    expression,
    fixSelection,
    identifiers,
    pinnedUnit,
    prefixEntry,
    recentExamples: historyUnitExamples,
    recentUnits,
    requiredGroup: requiredUnitGroup,
    selection,
    unitSystem,
  });
  const resetPalette = unitRail.reset;
  const activePrefix = unitRail.activePrefix;
  const paletteTarget = unitRail.target;

  const visibleDiagnosis = unitRail.hint.kind === "complete" ? "" : liveDiagnosis;

  /** 結果のすぐ横で切り替えられる、同じ次元の単位。 */
  const conversionUnits = useMemo(() => {
    const symbols: string[] = [];
    const current = displayUnit;
    if (current) symbols.push(current);
    compatibleUnitGroups.forEach((group) => {
      visibleGroupUnits(group).forEach((unitOption) => {
        if (!symbols.includes(unitOption.symbol)) symbols.push(unitOption.symbol);
      });
    });
    return symbols.slice(0, 10);
  }, [compatibleUnitGroups, displayUnit, visibleGroupUnits]);

  const targetUnitForSample = useCallback((sample: SampleCalculation) => {
    if (unitSystem === "us") {
      if (sample.id === "length-add") return "in";
      if (sample.id === "speed") return "mph";
      if (sample.id === "distance") return "mi";
      if (sample.id === "pressure") return "psi";
      if (sample.id === "work") return "BTU";
      if (sample.id === "power") return "hp";
    }
    if (unitSystem === "uk") {
      if (sample.id === "speed") return "mph";
      if (sample.id === "distance") return "mi";
      if (sample.id === "pressure") return "psi";
    }
    return sample.targetUnit;
  }, [unitSystem]);

  const copy = COPY[language];


  const onboardingSlides = ONBOARDING_SLIDES[language];
  const isLastOnboardingSlide = onboardingStep === onboardingSlides.length - 1;

  const display = useMemo(() => {
    void measuringStandard;
    if (!result) return null;
    // SI表記は成功・失敗どちらの経路でも使うので先に組み立てておく。
    // numeric/unitLabel は「いま画面に出している値」を数値と単位に分けたもの。分数・π表示
    // （lib/exact-value.ts）はこの数値の方だけを言い換えるので、valueの文字列から数値を
    // 切り出し直すことはしない（ロケールの桁区切り・指数表記を再パースする羽目になるため）。
    const si = formatQuantity(result, undefined, locale, resultDigits);
    const siUnitLabel = isDimensionless(result.dimension) ? "" : formatDimension(result.dimension, locale);
    try {
      if (!displayUnit) {
        return { value: si, numeric: result.siValue, unitLabel: siUnitLabel, si, error: "", isFallback: false };
      }
      const converted = convertQuantity(result, displayUnit, locale);
      return {
        value: `${formatNumberForLocale(converted.value, locale, resultDigits)} ${converted.unit}`,
        numeric: converted.value,
        unitLabel: converted.unit,
        si,
        error: "",
        isFallback: false,
      };
    } catch (cause) {
      // 次元不一致だけでなく、不正な単位文字列（例: プリセットの presetUnit パラメータ）など
      // 実際の失敗理由をそのまま見せる。決め打ちの「次元が違う」で握りつぶさない。
      // エンジンのエラー(UnitError)は現在の言語で表示する。UnitError以外は従来どおり
      // Error.message をそのまま出す（バックアップ処理など別系統のエラーもここを通るため）。
      const fallback = copy.cannotConvertUnit;
      // 値そのものは出せているのに表示単位だけが合わないケース（例: cmを選んだまま
      // 100km/2h のような速さの式に変えた）で「—」を出すと、比較表には各単位の値が
      // 並んでいるのに肝心の結果だけ消えるという分かりにくい画面になる。値はSI表記へ
      // フォールバックし、理由は警告として値の下に残す。計算ノート側
      // （lib/notebook-export-model.ts の resolveNotebookStepDisplay）が既に同じ扱いなので、
      // 画面ごとに挙動が違わないよう揃える。
      return {
        value: si,
        numeric: result.siValue,
        unitLabel: siUnitLabel,
        si,
        error: cause instanceof Error ? (unitErrorMessage(cause, language) ?? cause.message) : fallback,
        isFallback: true,
      };
    }
    // measuringStandardが変わるとcup/tbsp/tspの換算値が変わるため、依存配列に含めて表示単位を再計算させる（値自体は使わない）。
  }, [copy, displayUnit, language, locale, measuringStandard, result, resultDigits]);

  // SIチップの点灯条件。表示単位が未指定のときに加えて、次元が合わずSI表記へフォールバック
  // しているときも点灯させる（そのとき実際に表示している値はSI表記そのものなので）。

  // 進数入力モード中の変換結果。expressionには接頭辞を含まない生の桁だけが入っている
  // （接頭辞は表示のときだけ足す）ので、パースにも接頭辞なしの生の桁をそのまま渡す。
  const baseInputParse = useMemo(
    () => (baseInputMode !== null ? parseBaseInput(expression, baseInputMode) : null),
    [baseInputMode, expression],
  );
  // 結果カードの基数チップは「出た答えをどの基数で読むか」だけを切り替える表示専用の列。
  // 以前はここが入力モードの開始も兼ねていたが、同じ見た目で意味が2通りになり、
  // 「押すと入力欄が変わる」のか「表示が変わるだけ」なのか区別できなかった。入力側の基数切り替えは
  // 入力欄の直下の別バーに分けてある。
  // 表示単位が付いていると画面の数値とsiValueが食い違う（例: 200%は画面表示が200・siValueは2）ので、
  // 表示単位が空のときだけ出す。
  // 過去の行を2進や16進で出している間は、10進へ戻せるよう出しておく。
  const showBaseChips = (canRepresentInBase(result ?? undefined) && !displayUnit) || activeBase !== 10;

  // 小数以外の読み方（有効数字・分数・科学表記）。過去の行と同じ関数で決める。
  const answerForms = useMemo(
    () => (display && baseInputMode === null
      ? resolveAnswerForms({ expression, numeric: display.numeric, unit: display.isFallback ? "" : displayUnit, locale, maxDigits: resultDigits })
      : NO_ANSWER_FORMS),
    [baseInputMode, display, displayUnit, expression, locale, resultDigits],
  );

  // 並べる行。編集中の行がもう計算できていれば、参照している後ろの行も打っている間から計算し直して見せる
  // （保存は確定したとき）。読み方は全行まとめて切り替わるので、保存した文字列ではなく値から作る。
  const editedText = expression.trim();
  const isEdited = Boolean(activeEntry) && baseInputMode === null && editedText !== activeEntry?.expression;
  const sheetHistory = useMemo(
    () => (isEdited && result && activeId !== null
      ? recalculateSheet({ history, constants, change: { kind: "edit", id: activeId, expression: editedText, requestedUnit: targetUnit.trim() }, describe: describeLine }).history
      : history),
    [activeId, constants, describeLine, editedText, history, isEdited, result, targetUnit],
  );
  const tapeLines = useMemo((): LineView[] => {
    // 計量カップの規格や自作単位を変えると、同じ単位記号でも換算値が変わる。
    const unitsKey = [measuringStandard, ...customUnits.map((unit) => `${unit.symbol}:${unit.scale}:${unit.offset ?? 0}`)].join("|");
    return buildTapeLines(sheetHistory, activeId, lineLimit).map((line) => ({ ...line, ...resolveTapeAnswer(line.entry, locale, resultDigits, unitsKey) }));
  }, [activeId, customUnits, lineLimit, locale, measuringStandard, resultDigits, sheetHistory]);

  // 並べるチップ。小数は常に、それ以外は入力中の行か過去の行のどれかをその形で出せるときだけ。
  // 全部の行をまとめて切り替えるので、入力中の行だけで決めると過去の行を戻せなくなる。stateが出せない形を
  // 指していても表示側で小数へ戻る（exactValueと同じ扱い）ので、stateは消しに行かない。
  const availableValueForms = useMemo(() => {
    const offers = (form: Exclude<ValueForm, "decimal">) => Boolean(answerForms[form]) || tapeLines.some((line) => line.forms[form]);
    return VALUE_FORMS.filter((form) => form === "decimal" || offers(form));
  }, [answerForms, tapeLines]);

  const answerParts: AnswerParts = baseInputParse
    ? { text: baseInputParse.status === "ok" ? String(baseInputParse.value) : "", scientific: null }
    : display && result
      ? resolveAnswerParts({ activeBase, decimalText: display.value, form: valueForm, forms: answerForms, quantity: result, unit: displayUnit, unitLabel: display.unitLabel })
      : { text: "", scientific: null };

  /** 結果カードがいま何を出しているか。答えの数字そのものは入力欄の中（answerPrefix）に出る。 */
  const resultMode: "base" | "value" | "diagnosis" | "incomplete" | "empty" =
    baseInputParse && baseInputParse.status === "ok"
      ? "base"
      : baseInputMode !== null
        ? "empty"
        : display
          ? "value"
          : visibleDiagnosis
            ? "diagnosis"
            : expression.trim()
              ? "incomplete"
              : "empty";
  /** 編集中の式のすぐ下に出す警告。 */
  const lineWarning = error || (resultMode === "diagnosis" ? visibleDiagnosis : "");
  // 式の右に出す答え。
  const answerPrefix = resolveAnswerPrefix(answerMode, expression, answerParts.text);

  // 上の行を見ている間に打ち始めたら、編集中の行まで戻す。
  useEffect(() => {
    revealActiveLine();
  }, [activeId, expression, revealActiveLine, unitMenu]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  const rememberUnit = (symbol: string) => {
    const trimmed = symbol.trim();
    if (!trimmed) return;
    setRecentUnits((current) => [trimmed, ...current.filter((unitSymbol) => unitSymbol !== trimmed)].slice(0, RECENT_UNIT_LIMIT));
  };

  const describeUnresolved = (segment: ExpressionSegment) => {
    const suggestion = getUnitSuggestions(segment.text, { system: unitSystem, limit: 1, includeUnit })[0];
    const canonical = segment.canonical ?? suggestion?.unit.symbol;
    return canonical ? copy.unresolvedUnitSuggestion(segment.text, canonical) : copy.unresolvedUnitUnknown(segment.text);
  };

  // 新しい行の保存が終わる前にもう一度 `=` が押されると、同じ計算が2行になる。
  const isAddingLineRef = useRef(false);
  const calculate = async (expressionOverride?: string, targetUnitOverride?: string) => {
    if (isAddingLineRef.current) return;
    const input = (expressionOverride ?? expression).trim();
    // サンプルは、どの行を編集していても新しい行に入る。
    const line = expressionOverride === undefined ? activeEntry : undefined;
    const requestedUnit = (targetUnitOverride ?? targetUnit).trim();
    // 履歴に残す表示単位は、画面に実際に出ている単位（自動選択を含む）。
    const selectedTargetUnit = targetUnitOverride ?? displayUnit;
    if (!input) {
      setError(copy.enterExpression);
      return;
    }
    // 使えない単位だけを修正候補へ誘導する（未定義の定数・関数参照はここでは扱わず、下の計算エラーに任せる）。
    // 既に計算済みの analysis（生の expression 基準）を使い、トリム済み文字列を再解析して
    // インデックスがずれる（例: 先頭に空白がある式）ことを避ける。
    const unresolvedUnits = expressionOverride ? [] : analysis.unresolved.filter((segment) => segment.kind === "unknown-unit");
    const unresolvedUnit = unresolvedUnits[unresolvedUnits.length - 1];
    if (unresolvedUnit) {
      setError(describeUnresolved(unresolvedUnit));
      setFixSelection({ start: unresolvedUnit.start, end: unresolvedUnit.end, text: unresolvedUnit.text });
      setUnitMenu(unitMenuFor(expression, unresolvedUnit));
      playErrorShake();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setError("");
    setNotice("");
    isAddingLineRef.current = !line;
    try {
      // リアルタイム表示と同じ評価関数を使う（定数定義の扱いが2箇所でずれないようにするため）。
      // 保存は副作用なので、確定操作であるここだけで行う。
      const { quantity, definition } = evaluateCalculatorInput(input, availableConstants);
      if (definition && !line) {
        await upsertConstant(definition.symbol, definition.expression);
      }
      if (definition) setNotice(copy.constantSaved(definition.symbol));
      setAnswerMark({ expression: expressionOverride ?? expression, kind: "confirmed" });
      setUnitMenu(null);
      playResultReveal();
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // 表示単位が結果に合わないときは、行き止まりにせずSI標準へ戻す。
      let usedTargetUnit = selectedTargetUnit.trim();
      let output = formatQuantity(quantity, undefined, locale, resultDigits);
      if (usedTargetUnit) {
        try {
          output = formatQuantity(quantity, usedTargetUnit, locale, resultDigits);
        } catch {
          usedTargetUnit = "";
          setTargetUnit("");
          setNotice(copy.unitDoesNotFit(selectedTargetUnit.trim()));
        }
      }
      if (Platform.OS === "ios") {
        try {
          UnitCalculatorWidget.updateSnapshot({
            expression: input,
            result: output,
            siResult: formatQuantity(quantity, undefined, locale, resultDigits),
            // ネイティブのホーム画面ウィジェットはen/jaの文言しか持っていない（i18n.tsのAppLanguage拡張とは別スコープ）ため、
            // 新しく追加した言語はウィジェット側の既定言語（英語）にフォールバックする。
            locale: language,
          });
        } catch {
          // Widgets require a newly generated iOS development or production build.
        }
      }
      try {
        if (line) {
          await changeHistory({ kind: "edit", id: line.id, expression: input, requestedUnit }, describeLine);
          return;
        }
        const id = `${Date.now()}-${input}`;
        setActiveId(id);
        await addHistoryEntry({
          id,
          expression: input,
          resultText: output,
          quantity,
          targetUnit: usedTargetUnit,
          unitChosen: requestedUnit !== "" && requestedUnit === usedTargetUnit,
          createdAt: new Date().toISOString(),
        });
      } catch {
        setNotice(copy.historySaveFailed);
      }
    } catch (cause) {
      // エンジンのエラー(UnitError)は現在の言語で表示する。UnitError以外は従来どおり
      // Error.message をそのまま出す（バックアップ処理など別系統のエラーもここを通るため）。
      // 結果カードに同じ診断（liveDiagnosis）が既に出ているときは赤帯を重ねない。同じ文言が
      // 2箇所に出るうえ、帯の挿入で結果カード以下が100px近く押し下げられるため。
      const alreadyDiagnosed = !expressionOverride && cause instanceof UnitError && Boolean(visibleDiagnosis);
      if (!alreadyDiagnosed) setError(cause instanceof Error ? (unitErrorMessage(cause, language) ?? cause.message) : copy.expressionCalculationFailed);
      playErrorShake();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      isAddingLineRef.current = false;
    }
  };

  /** プログラムから式を書き換えた直後にキャレットを挿入位置の直後へ移すための共通処理。
   * 渡した位置は HiddenExpressionInput が一度だけ反映し、以降はユーザー自身のカーソル操作を邪魔しない。
   *
   * **ここで接頭語の記録（prefixEntry）を必ず捨てる。** キャレットが動く＝押した直後ではなくなる
   * ので、記録を残すと「離して戻る」だけでトグルが復活し、利用者がもう接頭語のつもりでいない
   * 1文字を消したり差し替えたりする（`⌫` で式を編集してから戻った場合も同じ）。接頭語キー自身と
   * 補完の確定は**この呼び出しの後で**改めて `setPrefixEntry` するので、意図した記録だけが残る。 */
  const placeCaret = (position: number) => {
    const next = { start: position, end: position };
    setUnitMenu(null);
    setSelection(next);
    setPendingSelection(next);
    setPrefixEntry(null);
  };

  /** 式の表示欄をタップしたときの共通処理。答えを消して式だけを見せ、キャレットを動かす。**OSのキーボードは出さない**。
   *
   * 出すと画面の下半分を覆ってキーパッドが隠れるので、式を組み立てるたびに閉じる操作が要る
   * （Androidで実際にそうなっていた）。この電卓は数字・演算子・単位・接頭語をすべて画面の
   * キーで打てるので、OSのキーボードが要るのは定数名・単位名を打つときだけ。出すかどうかは
   * ツール行のキーボードキーで利用者が決める。
   *
   * **Webだけは従来どおりフォーカスを移す。** あちらに軟キーボードは無く、フォーカスが無いと
   * 物理キーボードからの入力を受け取れない（式を打てなくなる）。 */
  const placeCaretFromTap = (position: number) => {
    markUserInteraction();
    if (Platform.OS === "web") expressionInputRef.current?.focus();
    placeCaret(Math.max(0, Math.min(expression.length, position)));
    setAnswerMark({ expression, kind: "hidden" });
  };

  /** OSのキーボードを出す・閉じる（編集キー行のキーボードキー）。
   *
   * **出すのは setTimeout 越しに。** 別の Pressable の onPress からその場で focus() を呼ぶと
   * 実機でキーボードが上がらないこと（旧・単位検索パネルが同じ形で 50ms 遅らせていた）。 */
  const toggleKeyboardInput = () => {
    markUserInteraction();
    if (isKeyboardInputActive) {
      expressionInputRef.current?.blur();
      return;
    }
    setTimeout(() => expressionInputRef.current?.focus(), 50);
  };

  // 履歴の非同期復元が、ユーザー自身の操作を後から上書きしないようにするための記録。
  // 式の中身の比較だけでは、全消し(AC)や「打ってから消した」で式が初期値（空）に戻ったときに
  // 「まだ何もしていない」と誤判定してしまうため、操作そのものをここで覚えておく。
  const hasUserInteractedRef = useRef(false);
  // 注意: この関数を applyTargetUnit / chooseUnit のような「render中に呼ばれる関数（renderUnitChip）から
  // 辿れる」関数の中に置くと、react-hooks/refs が「render中のref参照」として誤検知する
  // （実際にはonPressの中でしか実行されないが、ルールは遅延コールバックと区別できない）。
  // そのため表示単位の変更は、関数の中ではなくJSXのonPressハンドラ側で記録している。
  const markUserInteraction = () => {
    hasUserInteractedRef.current = true;
  };

  // 確定は = キーだけでなく、OSのキーボードの改行（onSubmitEditing）からも
  // 起きる。経路ごとに書くと必ずどれかが漏れる（実際に = キー以外は進数の生の桁をそのまま
  // 通常の式として評価しようとしていた）ので、確定は必ずこの1関数を通す。
  const submitCalculation = () => {
    // = を押した時点で「この計算はここまで」なので、結果が出ても出なくても（空・未対応の単位・
    // 評価エラーで calculate() が途中で戻る場合も）パレットのカテゴリ選択は文脈依存の候補へ戻す。
    // 成功時だけ戻すと、失敗した式を直しているあいだ古いカテゴリの単位が並び続ける（CodeRabbitが#69で検出）。
    resetPalette();
    if (baseInputMode !== null) {
      // 進数入力モードでは確定は「計算」ではなく「その基数の生の桁を10進の数値へ変換する」操作。
      // 変換できないとき（空・不正な桁）は何もしない。=を押すまでエラーを出さない通常の
      // 電卓の方針に合わせ、ここでもエラー表示はしない。
      const parsed = parseBaseInput(expression, baseInputMode);
      if (parsed.status === "ok") {
        const decimalText = String(parsed.value);
        setExpression(decimalText);
        placeCaret(decimalText.length);
        setBaseInputMode(null);
      }
      return;
    }
    void calculate();
  };

  /** 編集キーでキャレットを1文字ずつ動かす。選択範囲があるときは、その端へ寄せるだけにする。
   *
   * **前後の順に正規化してから見ること。** Androidの選択は start=ドラッグの始点・end=終点なので、
   * 後ろから前へドラッグすると start > end で届く。素の値のまま「< なら start・> なら end」に
   * すると、逆順の選択のときだけ `<` が右へ・`>` が左へ動く（プレビューの帯は正規化して
   * 描いているので、見えている選択と操作が食い違う）。 */
  const moveCaret = (delta: -1 | 1) => {
    markUserInteraction();
    setAnswerMark(null);
    const { start, end, hasRange } = normalizeSelection(expression.length, selection.start, selection.end);
    if (hasRange) {
      placeCaret(delta < 0 ? start : end);
      return;
    }
    placeCaret(Math.max(0, Math.min(expression.length, start + delta)));
  };

  // literal=true はパネル（べき乗・関数・記号・英字）からの素の挿入。接頭語キーと同じ文字（m・k…）でも
  // トグルにしない（英字パネルで `mm` と打つ2文字目が取り消しになる、という事故を防ぐ）。
  const pressKey = (key: string, literal = false) => {
    markUserInteraction();
    // **`literal` のときの `=` は計算ではなく文字の挿入。** `ABC` パネルの `=` は
    // 定数の定義（`R = 4.7kΩ`）を書くためのキーで、押すと確定してしまっては使いようが無い
    // （実機で指摘された）。確定はキーパッドの `=` と OSキーボードの改行が担う。
    if (key === "=" && !literal) {
      submitCalculation();
      return;
    }
    // 接頭語キーは直前の数値に付けるものなので、確定後でも続きとして扱う。
    const startsNew = baseInputMode === null && key !== "AC" && key !== "⌫" && (literal || !isPrefixKey(key)) && startsNewExpression(answerMode, key);
    // 式を元と同じ綴りに打ち直したときに古い印（確定・編集中）が復活しないよう、打鍵ごとに捨てる。
    setAnswerMark(null);
    // 進数入力モード中は、その基数の桁とAC・⌫以外を一切受け付けない。キーパッド側の disabled
    // だけでは関数パネルのキーが pressKey("sin(") を直接呼べてしまい、確定できない
    // 桁が混ざる。入力の経路が複数あるので、ここでも弾く。
    if (baseInputMode !== null && key !== "AC" && key !== "⌫" && !isBaseDigitAllowed(key, baseInputMode)) return;
    // 演算子・括弧・べき乗・数学関数を押した時点で、書いているのは「次の項」なので単位パレットの
    // カテゴリ選択を解除して文脈依存の「候補」へ戻す（判定は lib/unit-input.ts の純関数。
    // 数字・小数点・⌫・キャレット移動・接頭語キーでは解除しない＝同じ項を書いている途中の操作）。
    if (shouldResetPaletteForKey(key)) resetPalette();
    // 式が変わればリアルタイムの結果も変わるので、= を押して出したエラーは持ち越さない
    // （そのままだと、新しい結果が出ているのに古い赤いメッセージが上に残る）。
    setError("");
    setNotice("");
    // 確定した行・空にした行で押したときは、その行に触らず新しい行を空で始める。
    if (key === "AC" && activeEntry && (answerMode === "confirmed" || !expression)) {
      openNewLine("", DEFAULT_TARGET_UNIT);
      return;
    }
    if (key === "AC") {
      // 全消し：式・キャレット位置・表示単位の指定・計算結果・エラー表示・案内文・進数入力モードを
      // まとめて初期状態に戻す。式に紐づかない履歴（history）はここでは消さない（履歴シート側に
      // 別の「消去」ボタンがある）。
      setExpression("");
      placeCaret(0);
      setTargetUnit(DEFAULT_TARGET_UNIT);
      setFixSelection(null);
      setBaseInputMode(null);
      resetPalette();
      void Haptics.selectionAsync();
      return;
    }
    // 確定した計算は上に積まれているので、値を打ち始めたら空の行から書く。
    if (startsNew) {
      openNewLine(`${draft.expression}${key}`);
      return;
    }
    // ここも前後の順に正規化してから使う。replaceExpressionRange は
    // `slice(0, start) + 置換 + slice(end)` なので、start > end のまま渡すと**間の文字が重複**する
    // （"12V/4.7kOhm" に start=7・end=4 で入れると "4.7" が重複して "12V/4.7X4.7kOhm" になる）。
    const { start, end } = normalizeSelection(expression.length, selection.start, selection.end);
    if (key === "⌫") {
      // 選択範囲があればまとめて削除し、無ければキャレットの直前の1文字だけを消す
      // （末尾を問わず、常にキャレット基準で削除する）。
      if (start !== end) {
        setExpression(replaceExpressionRange(expression, start, end, ""));
        placeCaret(start);
      } else if (start > 0) {
        setExpression(replaceExpressionRange(expression, start - 1, start, ""));
        placeCaret(start - 1);
      }
      setFixSelection(null);
      // 式を削った時点で接頭語の記録は無効（placeCaret が捨てるが、削る文字が無くて
      // placeCaret を通らない経路＝先頭での ⌫ でも残さない）。
      setPrefixEntry(null);
      return;
    }
    // **接頭語キーはトグル。**（同じキーで取り消し・別のキーで差し替え。判断は
    // lib/unit-input.ts の resolvePrefixKeyPress。null なら通常の挿入として続ける。）
    // **進数入力モード中はトグルに入れない。** isBaseDigitAllowed("c", 16) は真なので、
    // キーパッドの disabled をすり抜ける経路が将来できると、16進の桁の c が接頭語の
    // セント扱いで消えることになる。
    if (baseInputMode === null && !literal && isPrefixKey(key)) {
      const toggled = resolvePrefixKeyPress({ expression, selection, prefixEntry, key });
      if (toggled) {
        setExpression(toggled.expression);
        placeCaret(toggled.caret);
        setFixSelection(null);
        setPrefixEntry(toggled.prefixEntry);
        return;
      }
    }
    const inserted = key === "×" ? "×" : key === "÷" ? "÷" : key;
    // 選択範囲があれば置き換え、無ければキャレット位置へそのまま挿入する（末尾への追記ではない）。
    setExpression(replaceExpressionRange(expression, start, end, inserted));
    placeCaret(start + inserted.length);
    setFixSelection(null);
    setPrefixEntry(!literal && isPrefixKey(key) ? { start, end: start + inserted.length, prefix: inserted } : null);
  };

  // 進数入力を始められるのは、式が空か、そのまま別の基数へ読み替えられる10進の整数のときだけ。
  // 途中式（3+4 など）や単位付きの式から始めても読み替えようがないため、入口自体を無効にする。
  const canStartBaseInput = !expression.trim() || parseBaseInput(expression, 10).status === "ok";

  // 入力欄の下のバーで基数を押したときの効果。打ち込み済みの値は捨てず、表記だけを新しい基数へ
  // 書き換える（16進のFFで BIN を押すと 11111111、DEC を押すと 255）。以前は無条件にクリアして
  // いたため、DECを押しただけで打った値が消えていた。
  const pressBaseInputChip = (base: NumberBase) => {
    if (baseInputMode === null || base === baseInputMode) return;
    // 安全整数を超える桁が入っているときは基数を変えない。変換できないのに基数だけ変えると、
    // 同じ桁の並びが新しい基数では妥当な別の値として通ってしまう（canSwitchBaseInputの説明を参照）。
    if (!canSwitchBaseInput(expression, baseInputMode)) return;
    setBaseInputMode(base);
    const converted = reinterpretBaseInput(expression, baseInputMode, base);
    // 空・不正な桁で変換できないときは、書き換えようが無いので入力をそのまま残す。
    if (converted === null) return;
    setExpression(converted);
    placeCaret(converted.length);
  };

  // 進数入力モードの入口（「単位付け」レールの 0x ボタン）。モード中に押すと確定を兼ねる
  // ＝ = キーと同じく10進の数値へ直してから通常入力に戻るので、押した値が消えない。
  const toggleBaseInput = () => {
    markUserInteraction();
    if (baseInputMode !== null) {
      // 確定できる桁が入っていれば = と同じく10進の数値へ直して戻る。
      if (parseBaseInput(expression, baseInputMode).status === "ok") {
        submitCalculation();
        return;
      }
      // 空のまま・確定できない桁（安全整数を超える長さ等）のときも必ず抜けられるようにする。
      // submitCalculationは確定できないと何もせず戻るので、これが無いと入口を押し直しても
      // モードから出られず、ACしか逃げ道が無くなる。式として評価できない桁は残さず消す。
      setExpression("");
      placeCaret(0);
      setBaseInputMode(null);
      resetPalette();
      return;
    }
    if (!canStartBaseInput) return;
    setError("");
    setNotice("");
    // ボタンの表記どおり16進で始める。10進の整数が入っていればその場でFFのような16進表記になり、
    // 「10進→16進」もこのボタン1つで済む（戻したいときはバーのDECを押せばよい）。
    setBaseInputMode(16);
    const converted = reinterpretBaseInput(expression, 10, 16);
    if (converted === null) return;
    setExpression(converted);
    placeCaret(converted.length);
  };

  /** 答えを消した状態（式をタップした後）で表示の切り替えを押したら、効果が見えるように答えを戻す。 */
  const revealHiddenAnswer = () => setAnswerMark((mark) => (mark?.kind === "hidden" ? null : mark));

  const applyTargetUnit = (unit: string) => {
    revealHiddenAnswer();
    setTargetUnit(unit);
    // 確定した行の単位は、選んだ時点でその行に残す。
    if (activeEntry && answerMode === "confirmed") {
      void changeHistory({ kind: "edit", id: activeEntry.id, expression: activeEntry.expression, requestedUnit: unit }, describeLine).catch(() => setNotice(copy.historySaveFailed));
    }
    rememberUnit(unit);
    setError("");
    if (result) {
      playResultPulse();
      void Haptics.selectionAsync();
    }
  };

  /**
   * 単位を反映する範囲を決める。ユーザーが範囲選択しているなら、その選択こそが「ここを置き換えたい」
   * という明確な指示なので最優先する（選択を無視してキャレット基準で判定すると、例えば「5cm」の
   * "cm" を選んで km を押したときに "5kmcm" になってしまう）。選択が無いときだけ fallback を使う。
   */
  const unitTargetRange = (fallback: { start: number; end: number }) => {
    if (selection.start === selection.end) {
      return { start: Math.min(fallback.start, expression.length), end: Math.min(fallback.end, expression.length) };
    }
    const { start, end } = normalizeSelection(expression.length, selection.start, selection.end);
    return { start, end };
  };

  /** 入力補助バーの候補をタップしたとき、案内した範囲（修正・補完・単位付けの対象）をそのまま置き換える。
   * 範囲もラベルも paletteTarget を見る（画面に出ている案内と実際に書き換わる場所を必ず一致させる）。 */
  const applyUnitCandidate = (symbol: string) => {
    const wasFixingError = paletteTarget.kind === "fix";
    const { start, end } = unitTargetRange({ start: paletteTarget.start, end: paletteTarget.end });
    setExpression(replaceExpressionRange(expression, start, end, symbol));
    placeCaret(start + symbol.length);
    setFixSelection(null);
    setPrefixEntry(null);
    rememberUnit(symbol);
    // 押した単位を替えたあとも、替えた単位を示したままにして続けて選び直せるようにする。
    if (pinnedUnit) {
      setAnswerMark(null);
      setUnitMenu({ kind: "expression", expression: replaceExpressionRange(expression, start, end, symbol), start, end: start + symbol.length, text: symbol, canonical: symbol, isUnknown: false });
    }
    setError("");
    setNotice("");
    if (wasFixingError) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else void Haptics.selectionAsync();
  };

  // 単位シートは「結果をどの単位で表示するか」（display）と「式へ挿す単位を綴りで探す」（insert）の
  // 2用途。挿入側の通常の経路は単位パレット（カテゴリ行＋レール）で、シートはカテゴリを辿るより
  // 綴りで探した方が早いときの入口（「他 ›」の検索は表示単位にしか効かず、入力側から使えないと
  // 報告された）。
  const openUnitPicker = (mode: "display" | "insert" = "display") => {
    setUnitPickerMode(mode);
    // 表示単位のシートには検索欄が無いので、検索語は必ず空にする（残っていると
    // `unitSearch.trim()` の分岐が検索結果の画面を出してしまう）。
    setUnitSearch("");
    setShowUnitPicker(true);
    // 挿入のための検索は「綴りを打ちたい」場面なので、シートが滑り込んだあと検索欄へフォーカスする
    // （表示単位の方は候補チップを眺めて選ぶことが多いので出さない）。
    if (mode === "insert") setTimeout(() => unitSearchRef.current?.focus(), 350);
  };

  // 単位レールへ渡すものは参照を固定する（打鍵のたびに新しい関数を渡すと、候補が同じでも描き直される）。
  const railActionsRef = useRef({ applyUnitCandidate, openUnitPicker, toggleBaseInput });
  useInsertionEffect(() => {
    railActionsRef.current = { applyUnitCandidate, openUnitPicker, toggleBaseInput };
  });
  const stableApplyUnit = useCallback((symbol: string) => railActionsRef.current.applyUnitCandidate(symbol), []);
  const stableOpenUnitSearch = useCallback(() => railActionsRef.current.openUnitPicker("insert"), []);
  // 進数入力の入口。式が空か10進の整数のときだけ出す（途中式からは基数を読み替えようが無い）。
  // 単位の仲間に見えないよう、進数チップと同じ色の丸いボタンにしている。
  const baseInputEntry = useMemo(() => (canStartBaseInput ? (
    <Pressable accessibilityLabel={COPY[language].baseInput} onPress={() => railActionsRef.current.toggleBaseInput()} style={({ pressed }) => [styles.baseEntryButton, pressed && styles.pressed]}>
      <Text style={styles.baseEntryText}>0x</Text>
    </Pressable>
  ) : null), [canStartBaseInput, language, styles]);

  // シートのチップの点灯は「今の表示単位」を示すものなので、式へ挿す用途のときは何も点けない。
  const pickerChipActive = (symbol: string) => unitPickerMode === "display" && displayUnit === symbol;

  const chooseUnit = (unit: string) => {
    if (unitPickerMode === "insert") applyUnitCandidate(unit);
    else applyTargetUnit(unit);
    setUnitSearch("");
    setShowUnitPicker(false);
  };

  /** 式を丸ごと入れ替えて、`id` の行（null は新しい行）を編集中にする。 */
  const loadLine = (id: string | null, text: string, unit: string, caret = text.length) => {
    setActiveId(id);
    // 進数入力モードのまま通常の式を読み込むと、桁の制限が効いたまま計算もできない
    // 宙ぶらりんの状態になる。式を丸ごと差し替える経路では必ずモードを解除する。
    setBaseInputMode(null);
    resetPalette();
    setExpression(text);
    placeCaret(Math.min(caret, text.length));
    setTargetUnit(unit);
    setFixSelection(null);
    setError("");
    setNotice("");
  };

  /** 行を離れるときに、書き換えた内容を残す。計算できない式も文字は残し、空にした行は元に戻す
   * （消すのは × だけにして、AC を押しただけの行が消えないようにする）。 */
  const commitActiveLine = () => {
    const parsed = baseInputMode === null ? null : parseBaseInput(expression, baseInputMode);
    const text = parsed ? (parsed.status === "ok" ? String(parsed.value) : "") : expression.trim();
    if (!activeEntry) return { expression: text, targetUnit };
    if (text && text !== activeEntry.expression) {
      void changeHistory({ kind: "edit", id: activeEntry.id, expression: text, requestedUnit: targetUnit.trim() }, describeLine).catch(() => setNotice(copy.historySaveFailed));
    }
    return draft;
  };

  const openLine = (entry: SavedCalculation, { answer, caret, menu }: OpenLineOptions) => {
    markUserInteraction();
    setDraft(commitActiveLine());
    loadLine(entry.id, entry.expression, entry.unitChosen === false ? "" : entry.targetUnit, caret);
    setAnswerMark(answer && !entry.failed ? { expression: entry.expression, kind: answer } : null);
    if (menu) setUnitMenu(menu);
    if (Platform.OS === "web") expressionInputRef.current?.focus();
  };

  /** 新しい行へ移る。書きかけがあればその続きから。 */
  const openNewLine = (text = draft.expression, unit = draft.targetUnit) => {
    commitActiveLine();
    loadLine(null, text, unit);
    setDraft(EMPTY_DRAFT);
    setAnswerMark(null);
  };

  const openNewLineRef = useRef(openNewLine);
  useEffect(() => {
    openNewLineRef.current = openNewLine;
  });

  const stepLine = (direction: "older" | "newer") => {
    const next = stepRecall(activeIndex, history.length, direction);
    if (next === activeIndex) return;
    if (next < 0) {
      markUserInteraction();
      openNewLine();
      return;
    }
    openLine(history[next], { caret: caretAtEnd ? undefined : selection.start });
  };

  /** 行を消して、案内の横に「元に戻す」を出す。 */
  const deleteFromSheet = (change: Extract<SheetChange, { kind: "delete" | "clear" }>, message: string) => {
    setError("");
    setNotice(message);
    void changeHistory(change, describeLine)
      .then((snapshot) => setUndo({ message, snapshot }))
      .catch(() => setNotice(copy.historySaveFailed));
  };

  const deleteLine = (entry: SavedCalculation) => {
    markUserInteraction();
    if (entry.id === activeEntry?.id) {
      loadLine(null, draft.expression, draft.targetUnit);
      setDraft(EMPTY_DRAFT);
      setAnswerMark(null);
    }
    deleteFromSheet({ kind: "delete", id: entry.id }, copy.lineDeleted(lineReference(entry.lineNumber as number)));
  };

  const deleteAllLines = () => {
    markUserInteraction();
    loadLine(null, "", DEFAULT_TARGET_UNIT);
    setDraft(EMPTY_DRAFT);
    setAnswerMark(null);
    deleteFromSheet({ kind: "clear" }, copy.allDeleted);
  };

  // Androidの戻るボタンでキーボードを閉じると onBlur が来ないことがあり、キーボードキーが
  // 点いたまま残る（次に押すと blur() が空振りして、出したいのに出ない）。OSがキーボードを
  // 隠した時点でこちらもフォーカスを外し、状態を実際の見た目に合わせる。
  useEffect(() => {
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      expressionInputRef.current?.blur();
      setKeyboardHeight(0);
    });
    // 高さは下から出るシート（sheetStyle）がキーボードを避けるのに使う。
    const shown = Keyboard.addListener("keyboardDidShow", (event) => setKeyboardHeight(event.endCoordinates?.height ?? 0));
    return () => {
      hidden.remove();
      shown.remove();
    };
  }, []);

  // 履歴はAsyncStorageから非同期に読み込まれるため、マウント直後は必ず空配列。isHistoryLoading
  // が false になった最初のタイミングで一度だけ、最後に計算した式(history[0])を反映する。
  // その間にユーザーが何か入力していたら（クイックアクション・プリセット復元含む）、
  // expression が initialExpressionRef.current（マウント時の""）から変わっているはずなので
  // resolveStartupExpression が null を返し、割り込んで上書きすることはない。
  useEffect(() => {
    if (isHistoryLoading) return;
    if (appliedStartupHistoryRef.current) return;
    appliedStartupHistoryRef.current = true;
    const restored = resolveStartupExpression({
      currentExpression: expression,
      initialExpression: initialExpressionRef.current,
      hasUserInteracted: hasUserInteractedRef.current,
      latestHistoryEntry: history[0],
    });
    if (!restored) return;
    setActiveId(history[0].id);
    setBaseInputMode(null);
    resetPalette();
    setExpression(restored.expression);
    placeCaret(restored.expression.length);
    setAnswerMark({ expression: restored.expression, kind: "confirmed" });
    setTargetUnit(history[0].unitChosen === false ? "" : restored.targetUnit);
    setFixSelection(null);
    setError("");
  }, [isHistoryLoading, history, expression, resetPalette]);

  useEffect(() => {
    const action = Array.isArray(quick) ? quick[0] : quick;
    const shortcut = getCalculatorQuickShortcut(action);
    if (!shortcut) return;
    if (appliedQuickRef.current === action) return;
    appliedQuickRef.current = action ?? null;
    if (shortcut.expression && shortcut.targetUnit) {
      openNewLineRef.current(shortcut.expression, shortcut.targetUnit);
      setNotice(action === "speed" ? copy.speedExampleReady : copy.pressureExampleReady);
    }
    if (shortcut.sampleCategory) {
      setSampleCategory(shortcut.sampleCategory);
      setNotice(copy.chooseSampleToStart);
    }
  }, [copy, language, quick]);

  useEffect(() => {
    const nextExpression = Array.isArray(presetExpression) ? presetExpression[0] : presetExpression;
    const nextUnit = Array.isArray(presetUnit) ? presetUnit[0] : presetUnit;
    if (!nextExpression) return;
    // 式と表示単位をまとめて1つのトークンにして比較する（式が同じで単位だけ違う遷移も拾う）。
    const presetToken = `${nextExpression}\u0000${nextUnit ?? ""}`;
    if (appliedPresetRef.current === presetToken) return;
    appliedPresetRef.current = presetToken;
    openNewLineRef.current(nextExpression, nextUnit ?? "");
    setNotice(copy.savedItemLoaded);
  }, [copy, language, presetExpression, presetUnit]);

  const applySample = (sample: SampleCalculation) => {
    markUserInteraction();
    const sampleTargetUnit = targetUnitForSample(sample);
    openNewLine(sample.expression, sampleTargetUnit);
    void calculate(sample.expression, sampleTargetUnit);
  };

  // サンプルを「選んだ」瞬間に確認する。閲覧（シートを開いて眺める）は自由にできるべきなので、
  // 確認するのはタップされた時点だけにする。入力が空なら壊すものが無いので即適用でよい。
  const selectSample = (sample: SampleCalculation) => {
    // 既に同じ式が入っているサンプル（一覧で光っている方）は置き換えても失うものが無いので確認しない。
    // 確定済みの行は残るので、失われるのは新しい行の書きかけだけ。
    if (!(activeEntry ? draft.expression : expression).trim() || sample.id === activeSampleId) {
      applySample(sample);
      setShowSamples(false);
      return;
    }
    // モーダルの中にConfirmDialogを重ねず、シートを閉じてから確認ダイアログを出す。
    setShowSamples(false);
    setPendingSample(sample);
  };

  const copyCalculation = async () => {
    if (!display) return;
    try {
      await Clipboard.setStringAsync(`${expression} ${answerParts.text.startsWith("≈") ? "" : "= "}${answerParts.text}`);
      setNotice(copy.copied);
    } catch {
      setError(copy.couldNotCopyCalculation);
    }
  };

  const suggestionLabel = (suggestion: UnitSuggestion) => (suggestion.unit.name ? localizedText(suggestion.unit.name, language) : undefined) ?? unitGroupLabel(suggestion.group.id);

  const renderUnitChip = (suggestion: UnitSuggestion, onPress: () => void, active = false) => (
    <Pressable
      accessibilityLabel={`${suggestion.unit.symbol} ${suggestionLabel(suggestion)}`}
      key={`${suggestion.group.id}-${suggestion.unit.symbol}`}
      onPress={onPress}
      style={({ pressed }) => [styles.unitChip, active && styles.unitChipActive, pressed && styles.pressed]}
    >
      <Text style={[styles.unitChipSymbol, active && styles.unitChipSymbolActive]}>{suggestion.unit.symbol}</Text>
      <Text numberOfLines={1} style={[styles.unitChipName, active && styles.unitChipNameActive]}>{suggestionLabel(suggestion)}</Text>
    </Pressable>
  );

  // 答えの単位を押したときの候補。式が変わったら（別の行へ移っても）閉じる。
  const answerUnitSuggestions = unitMenu?.kind === "answer" && unitMenu.expression === expression && baseInputMode === null && compatibleUnitGroups.length
    ? conversionUnits.map((symbol): UnitSuggestion => {
      const group = compatibleUnitGroups.find((entry) => entry.units.some((unit) => unit.symbol === symbol)) ?? compatibleUnitGroups[0];
      return { group, unit: group.units.find((unit) => unit.symbol === symbol) ?? { symbol, label: symbol } };
    })
    : null;
  // 編集中の行のすぐ下に出すもの。確定した行には、単位を押すまで何も出さない。
  const showUnitRail = baseInputMode === null && !answerUnitSuggestions && (answerMode !== "confirmed" || pinnedUnit !== null);

  // 答えの読み方の切り替え。小数・有効数字・厳密値・科学表記と基数は、どれか1つだけを選ぶものなので
  // 1つの切り替えにまとめる（片方を選んだらもう片方は既定へ戻す）。出せる形が2つ以上あるときだけ出す。
  // 選択中は「いま表示している読み方」。入力中の基数（baseInputMode）を混ぜないこと——10進の値を
  // 出しながらHEXが光る、という食い違いになる。
  const valueFormLabel = (form: ValueForm) => (form === "decimal" ? copy.decimalForm : form === "significant" ? copy.significantForm : form === "exact" ? copy.exactForm : copy.scientificForm);
  const formOptions = [
    ...(availableValueForms.length > 1 ? availableValueForms : []).map((form) => ({
      key: form as string,
      label: valueFormLabel(form),
      text: form === "scientific" ? SCIENTIFIC_FORM_LABEL : form === "significant" ? copy.significantFormShort : valueFormLabel(form),
      isActive: activeBase === 10 && form === valueForm,
      select: () => { setActiveBase(10); setValueForm(form); },
    })),
    // 「小数」があるときは、同じ意味の DEC を並べない。
    ...(showBaseChips ? NUMBER_BASES.filter((base) => base !== 10 || availableValueForms.length < 2) : []).map((base) => ({
      key: BASE_META[base].label,
      label: BASE_META[base].label,
      text: BASE_META[base].label,
      isActive: activeBase === base,
      select: () => { setValueForm("decimal"); setActiveBase(base); },
    })),
  ];
  const formSwitch = formOptions.length > 1 ? (
    <View style={styles.formSwitch}>
      {formOptions.map((option) => (
        <Pressable
          accessibilityLabel={option.label}
          accessibilityRole="button"
          accessibilityState={{ selected: option.isActive }}
          hitSlop={{ bottom: 6, top: 6 }}
          key={option.key}
          onPress={() => { markUserInteraction(); revealHiddenAnswer(); option.select(); }}
          style={({ pressed }) => [styles.formOption, option.isActive && styles.formOptionActive, pressed && styles.pressed]}
        >
          <Text style={[styles.formOptionText, option.isActive && styles.formOptionTextActive]}>{option.text}</Text>
        </Pressable>
      ))}
    </View>
  ) : null;

  // **キーパッドは打鍵のたびに作り直さない。**
  // `pressKey` は式・キャレット・パレットの状態を読むので毎レンダー新しい関数になる。それを
  // そのまま `onPress` に渡すと20個のキーのpropsが毎回変わり、キーパッド全体が作り直される。
  // 実機（moto g52j 5G・デバッグビルド）のReact Profilerで、キーパッドを含む下のクラスタが
  // **1打鍵あたり108〜154ms**（画面全体の約7割）かかっていた。キーの見た目と挙動は
  // 進数入力モード以外では何も変わらないので、参照をrefで固定してJSXごとメモ化する。
  // **ref の更新は effect で行うこと**（レンダー中に書くと react-hooks/refs が誤検知する）。
  // 続けて押されたキーは、キーボードが反映を待って layout effect から呼ぶ。それより先に最新の関数へ入れ替わるよう
  // insertion effect で更新する（effect だと1つ前の式を見た関数が呼ばれる）。
  const pressKeyRef = useRef(pressKey);
  useInsertionEffect(() => {
    pressKeyRef.current = pressKey;
  });
  const stablePressKey = useCallback((key: string) => pressKeyRef.current(key), []);
  const hasHistory = history.length > 0;
  // 過去の計算が無ければ、長押しも普通の AC として働かせる。
  const requestDeleteAll = useCallback(() => {
    void Haptics.selectionAsync();
    setConfirmDeleteAll(true);
  }, [setConfirmDeleteAll]);
  const stableInsertText = useCallback((text: string) => pressKeyRef.current(text, true), []);
  // 進数入力モード中は、演算子・小数点・括弧を全面的に無効化し（16進の桁のまま演算に入ると評価器が
  // 解釈できないため。まず=で10進へ確定させる）、数字キーはその基数で使えない桁だけを無効化する。
  const isKeyDisabledForBaseInput = useCallback(
    (key: string) => baseInputMode !== null && (BASE_INPUT_DISABLED_KEYS.includes(key) || (/^[0-9]$/.test(key) && !isBaseDigitAllowed(key, baseInputMode))),
    [baseInputMode],
  );
  const moveCaretRef = useRef(moveCaret);
  const toggleKeyboardInputRef = useRef(toggleKeyboardInput);
  useInsertionEffect(() => {
    moveCaretRef.current = moveCaret;
    toggleKeyboardInputRef.current = toggleKeyboardInput;
  });
  const stableMoveCaret = useCallback((delta: 1 | -1) => moveCaretRef.current(delta), []);
  const stableToggleKeyboardInput = useCallback(() => toggleKeyboardInputRef.current(), []);
  useEffect(() => {
  });
  const selectSampleRef = useRef(selectSample);
  const openLineRef = useRef(openLine);
  const deleteLineRef = useRef(deleteLine);
  const stepLineRef = useRef(stepLine);
  useInsertionEffect(() => {
    selectSampleRef.current = selectSample;
    openLineRef.current = openLine;
    deleteLineRef.current = deleteLine;
    stepLineRef.current = stepLine;
  });
  const stableSelectSample = useCallback((sample: SampleCalculation) => selectSampleRef.current(sample), []);
  const stableOpenLine = useCallback((entry: SavedCalculation, options: OpenLineOptions) => openLineRef.current(entry, options), []);
  const stableDeleteLine = useCallback((entry: SavedCalculation) => deleteLineRef.current(entry), []);
  const canRecallOlder = activeIndex < history.length - 1;
  const canRecallNewer = activeIndex >= 0;
  const recall = useMemo(
    () => ({ canGoOlder: canRecallOlder, canGoNewer: canRecallNewer, onStep: (direction: "older" | "newer") => stepLineRef.current(direction) }),
    [canRecallNewer, canRecallOlder],
  );
  // Web版の物理キーボード。フォーカスがどこにあっても（キーパッドを押した直後はキーに移っている）、
  // 矢印でカーソルと行を動かし、Enter で `=` と同じく確定する。ほかの入力欄・開いているシート・
  // Tab で選んだボタンの操作は奪わない。
  const usedTabKeyRef = useRef(false);
  const handleWebKey = (event: KeyboardEvent) => {
    if (event.key === "Tab") usedTabKeyRef.current = true;
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[aria-modal="true"]')) return;
    const focused = document.activeElement;
    const isExpressionFocused = focused === (expressionInputRef.current as unknown);
    if (!isExpressionFocused && (usedTabKeyRef.current || (focused && /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName)))) return;
    const { key } = event;
    if ((key === "ArrowLeft" || key === "ArrowRight") && !event.shiftKey) moveCaret(key === "ArrowLeft" ? -1 : 1);
    else if ((key === "ArrowUp" || key === "ArrowDown") && !event.shiftKey) stepLine(key === "ArrowUp" ? "older" : "newer");
    else if (key === "Enter") submitCalculation();
    else if (!isExpressionFocused && key === "Backspace") pressKey("⌫");
    else if (!isExpressionFocused && key.length === 1 && key !== " ") pressKey(key === "*" ? "×" : key === "/" ? "÷" : key, true);
    else return;
    // 続きは入力欄で受ける。日本語入力や Ω のような文字は、入力欄にフォーカスが無いと届かない。
    if (!isExpressionFocused) expressionInputRef.current?.focus();
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const handleWebKeyRef = useRef(handleWebKey);
  useEffect(() => {
    handleWebKeyRef.current = handleWebKey;
  });
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== "web") return;
    const onKeyDown = (event: KeyboardEvent) => handleWebKeyRef.current(event);
    const onPointerDown = () => { usedTabKeyRef.current = false; };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, []));

  // 編集キー行と接頭語キー行も、キーパッドと同じ理由でメモ化する（下のクラスタの残り）。
  // ここが見た目を変えるのはキャレットが端に来たとき・進数入力モード・接頭語の点灯・
  // キーボードの点灯だけで、**式が1文字変わっただけでは何も変わらない**。
  // 式のトークン列（色分けした一片とキャレット）。
  //
  // **キャレットを一片の Fragment の中に入れないこと。** 以前は
  // `pieces.map(...)` が `<Fragment key={piece}>{caret}<ExpressionPiece/></Fragment>` を返していて、
  // キャレットが隣の一片へ移るたびに**別の親の下へ移る＝アンマウント＋再マウント**になっていた。
  // ExpressionCaret は reanimated の共有値と `withRepeat` の点滅を持つので、1打鍵ごとにその
  // 初期化をやり直すことになる（点滅も毎回振り出しに戻るので、打っている間はほぼ点滅しない）。
  // **同じ配列の中で key を持つ兄弟**にすれば、React は再マウントせず位置を入れ替えるだけで済む。
  const expressionTokenNodes = (() => {
    const nodes: ReactNode[] = [];
    const caretNode = <ExpressionCaret colors={colors} fontSize={textMetrics.fontSize} key="caret" />;
    caretPreview.pieces.forEach((piece, index) => {
      const { segment } = piece;
      const isUnresolved = segment.kind === "unknown-unit" || segment.kind === "unknown-identifier";
      const style = segmentStyle(styles, segment.kind);
      // キャレットは「その一片の手前」に入る。文字の間に挟み込む形にすることで、
      // 等幅フォントの文字幅を自前で計算しなくても位置が必ず合う。
      if (caretPreview.caretIndex === index) nodes.push(caretNode);
      const selectedStyle = piece.selected ? styles.tokenSelected : null;
      const key = `${piece.start}-${index}`;
      // 候補を開いている単位。どの単位が変わるかを示す（キャレットで分割されていても全体を塗る）。
      const isMenuTarget = pinnedUnit !== null && pinnedUnit.start === segment.start && pinnedUnit.end === segment.end;
      if (!isUnresolved) {
        nodes.push(
          <ExpressionPiece
            key={key}
            length={piece.text.length}
            // 単位を押したときは末尾へ置く。途中に入ると、候補を開いている単位の塗りが2つに割れる。
            onPlaceCaret={segment.kind === "unit" ? () => placeCaretFromTap(segment.end) : placeCaretFromTap}
            onPress={segment.kind === "unit" ? () => setUnitMenu(unitMenuFor(expression, segment)) : undefined}
            proportional
            start={piece.start}
            style={selectedStyle}
          >
            <Text style={[style, piece.selected && styles.tokenSelectedText, isMenuTarget && styles.unitActive, isMenuTarget && styles.unitActiveText]}>{piece.text}</Text>
          </ExpressionPiece>,
        );
        return;
      }
      // 単位の書き間違いだけをタップで修正できるようにする。定数・関数の未定義参照は
      // 単位の候補を出しても意味がないため、見た目だけ知らせて修正候補は出さない。
      // 警告アイコンは分割後の最後の一片だけに出す（キャレットが単位の途中に来たときに
      // アイコンが2つ並ばないようにする）。
      const icon = piece.isSegmentEnd
        ? <IconSymbol name="exclamationmark.triangle.fill" size={13} color={isMenuTarget ? colors.surface : colors.error} />
        : null;
      nodes.push(
        <ExpressionPiece
          accessibilityLabel={segment.kind === "unknown-unit" ? `${segment.text} ${copy.unknown}` : undefined}
          key={key}
          length={piece.text.length}
          onPlaceCaret={placeCaretFromTap}
          // タップで開く修正範囲は分割前のセグメント全体。一片の範囲にすると
          // 単位の半分だけを差し替えることになる。
          onPress={segment.kind === "unknown-unit"
            ? () => { setFixSelection({ start: segment.start, end: segment.end, text: segment.text }); setUnitMenu(unitMenuFor(expression, segment)); }
            : undefined}
          proportional={false}
          start={piece.start}
          style={({ pressed }) => [styles.tokenUnknownWrap, selectedStyle, isMenuTarget && styles.unknownActive, pressed && styles.pressed]}
        >
          <Text style={[style, isMenuTarget && styles.unknownActiveText]}>{piece.text}</Text>
          {icon}
        </ExpressionPiece>,
      );
    });
    // 末尾（どの一片も始まらない位置）のキャレット。式が空のときもここに出る。
    if (caretPreview.caretIndex === caretPreview.pieces.length) nodes.push(caretNode);
    return nodes;
  })();

  // **閉じているシートの中身も毎レンダー作り直されている。** `visible={false}` のときReact Nativeの
  // Modal は何も描かないが、**JSXの中の `.map()` は親のレンダーで評価される**ので、式を1文字打つ
  // たびにサンプル一覧・履歴一覧・数学キーの要素が作り直されていた。中身は式に依存しないので、
  // キーパッドと同じようにメモ化する。**`{showX && ...}` で潰さないこと**——閉じるときのスライド
  // アニメーションの最中に中身が消えて、空のシートが滑り落ちる。
  /**
   * サンプルのシート。**カテゴリのチップは一覧の「下」に置く**（2026-09-21。利用者の指示）。
   *
   * シートの高さは中身で決まる（`compactSheet` は maxHeight だけ）ので、カテゴリによって
   * サンプルの件数が違うと**シート全体の高さが変わり、上に置いたチップ行が上下に動く**。
   * 続けて別のカテゴリを見るときに毎回チップを探し直すことになるので、
   * 「位置が変わってはいけないものは画面の下端から積む」（式キーボードのツール行と同じ規則）に
   * 合わせて一覧の下へ移した。下端からの距離はシートの paddingBottom だけなので常に一定になる。
   *
   * 一覧（縦スクロール）だけが伸び縮みするよう、**チップ行は `flexShrink: 0`・一覧は `flexShrink: 1`**
   * を明示する（RNの既定は `flexShrink: 0` なので、書かないと件数の多いカテゴリで
   * チップ行が潰れてチップが半分に切れる）。
   *
   * **チップ行は横スクロールにしない**（2026-09-21）。7件あるので端に隠れたタブは存在ごと
   * 気付かれない（`lab`・`math` は言語によっては最後尾に来る）。折り返せば2〜3行で全部見える。
   */
  const samplesSheet = useMemo(
    () => (
      <View style={styles.modalBackdrop}>
        <View style={sheetStyle}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{copy.samples}</Text>
            <Pressable accessibilityLabel={copy.close} onPress={() => setShowSamples(false)} style={styles.closeHelp}>
              <IconSymbol name="xmark" size={20} color={colors.muted} />
            </Pressable>
          </View>
          {/* key にカテゴリIDを渡して、切り替えのたびに ScrollView を作り直す。Androidの ScrollView は
              内容が縮んでも contentOffset をクランプしないので、件数の多いカテゴリ（電気は13件）で
              下までスクロールしたあと少ないカテゴリ（基本は4件）へ移ると、範囲外に残ったオフセットの
              せいで**一覧が空に見える**（単位レールの railScrollKey と同じ事象）。 */}
          <ScrollView key={activeSampleCategory} showsVerticalScrollIndicator={false} style={styles.sampleList} contentContainerStyle={styles.sampleListContent}>
            {visibleSamples.map((sample) => {
              const targetUnitLabel = targetUnitForSample(sample);
              const isActive = sample.id === activeSampleId;
              return (
                <Pressable
                  accessibilityState={{ selected: isActive }}
                  key={sample.id}
                  onPress={() => stableSelectSample(sample)}
                  style={({ pressed }) => [styles.sampleRow, isActive && styles.sampleRowActive, pressed && styles.cardPressed]}
                >
                  <View style={styles.sampleHeader}>
                    <Text numberOfLines={1} style={styles.sampleTitle}>{localizedText(sample.title, language)}</Text>
                    {isActive ? <IconSymbol name="checkmark" size={13} color={colors.primary} /> : null}
                    {targetUnitLabel ? <Text style={styles.sampleTarget}>→ {targetUnitLabel}</Text> : null}
                  </View>
                  <Text numberOfLines={2} style={styles.sampleDescription}>{localizedText(sample.description, language)}</Text>
                  <Text style={styles.sampleExpression}>{sample.expression}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {/* チップは横スクロールではなく折り返して全部見せる（7件あり、端に隠れると何のタブがあるか分からない）。
              並びは lib/locale-relevance.ts の言語別の関連度順で、「基本」だけは全言語で先頭に固定してある。 */}
          <View style={styles.sampleCategoryRail}>
            {visibleSampleCategories.map((category) => (
              <Pressable
                accessibilityState={{ selected: activeSampleCategory === category.id }}
                key={category.id}
                onPress={() => setSampleCategory(category.id)}
                style={({ pressed }) => [styles.categoryChip, styles.sampleCategoryChip, activeSampleCategory === category.id && styles.categoryChipActive, pressed && styles.pressed]}
              >
                <Text style={[styles.categoryChipText, styles.sampleCategoryChipText, activeSampleCategory === category.id && styles.categoryChipTextActive]}>{localizedText(category.label, language)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    ),
    [activeSampleCategory, activeSampleId, colors, copy, language, sheetStyle, stableSelectSample, styles, targetUnitForSample, visibleSampleCategories, visibleSamples],
  );

  const hasTape = history.length > 0;
  const saveToNotebook = () => router.push({ pathname: "/constants", params: { notebookExpression: expression, notebookUnit: targetUnit } });
  const saveToNotebookRef = useRef(saveToNotebook);
  const copyCalculationRef = useRef(copyCalculation);
  useEffect(() => {
    saveToNotebookRef.current = saveToNotebook;
    copyCalculationRef.current = copyCalculation;
  });
  // 計算に対する操作（サンプル・計算ノートへ保存・コピー）。文字を入れるキーではないのでカーソルの段に置く。
  // 答えが無いときも消さずに無効にする（出入りさせると隣のボタンが動く）。
  const canUseAnswer = baseInputMode === null && Boolean(display);
  const caretRowLeading = useMemo(
    () => (
      <>
        <Pressable onPress={() => setShowSamples(true)} style={({ pressed }) => [styles.toolButton, pressed && styles.pressed]}>
          <Text numberOfLines={1} style={styles.toolButtonText}>{copy.samples}</Text>
        </Pressable>
        <Pressable accessibilityLabel={copy.saveTemplate} disabled={!canUseAnswer} onPress={() => saveToNotebookRef.current()} style={({ pressed }) => [styles.iconButton, !canUseAnswer && styles.keyDisabled, pressed && styles.pressed]}>
          <IconSymbol name="bookmark.fill" size={14} color={colors.primary} />
        </Pressable>
        <Pressable accessibilityLabel={copy.copy} disabled={!canUseAnswer} onPress={() => void copyCalculationRef.current()} style={({ pressed }) => [styles.iconButton, !canUseAnswer && styles.keyDisabled, pressed && styles.pressed]}>
          <IconSymbol name="doc.on.doc" size={14} color={colors.primary} />
        </Pressable>
      </>
    ),
    [canUseAnswer, colors, copy, styles],
  );

  // 色分けしたトークン列そのものが入力欄。OSの TextInput はフォーカスが外れるとキャレットを描かないので、
  // キャレットもこちらで描く。
  const newLineReference = lineReference(nextLineNumber(history));
  const currentReference = activeEntry ? lineReference(activeEntry.lineNumber as number) : newLineReference;
  const linesBelowActive = activeIndex > 0;
  // 上の行を編集している間は、新しい行へ戻る場所を下に出しておく。
  const showNewLineRow = Boolean(activeEntry) && (linesBelowActive || answerMode !== "confirmed" || Boolean(draft.expression));
  const currentLine = (
          <View
      key="current"
      onLayout={({ nativeEvent: { layout: box } }) => { activeLineBoxRef.current = { height: box.height, y: box.y }; revealActiveLine(); }}
      style={[styles.sheetLine, !showNewLineRow && !linesBelowActive && styles.currentLine]}
    >
            <View style={styles.lineNumber}>
              <Text numberOfLines={1} style={[styles.lineNumberText, styles.lineNumberCurrent]}>{currentReference}</Text>
            </View>
            <Pressable
              // 文字の無い余白をタップしたときは末尾へ。一片の上をタップしたときは
              // ExpressionPiece 側が先に応答するので、ここには来ない。
              onPress={() => placeCaretFromTap(expression.length)}
              style={[styles.lineBody, styles.expressionDisplay, activeEntry && (showNewLineRow || linesBelowActive) && styles.lineDivider]}
            >
              <View style={styles.expressionTokens}>
                {baseInputMode !== null ? (
                  // 進数入力モード中は、16進の桁が単位・識別子として解析されて赤くなってしまうため、
                  // 既存のanalyzeExpressionによるハイライトは使わず「接頭辞＋生の桁」を単純に描く。
                  // キャレット移動はこのモードでも使えるので、ここでもカーソル位置を示す。桁は
                  // 解析せず単純な文字列なので、セグメントを切らずに前後で分けるだけでよい。
                  // 範囲選択中は通常の表示と同じく帯で示す（何が置き換わるかが要点）。
                  // 進数モードの桁も一片（ExpressionPiece）として描かないと、タップが親のPressableに
                  // 落ちて placeCaretFromTap(expression.length) が走り、キャレットが必ず末尾へ飛ぶ
                  // （次の桁が打った場所と違う位置に入る。CodeRabbitが#66で検出）。
                  <>
                    {/* 接頭辞は表示専用で expression の中に位置を持たないので、タップは先頭（0）に置く。 */}
                    <ExpressionPiece length={0} onPlaceCaret={placeCaretFromTap} proportional={false} start={0} style={null}>
                      <Text style={styles.tokenIdentifier}>{BASE_META[baseInputMode].prefix}</Text>
                    </ExpressionPiece>
                    {normalizedSelection.start > 0 ? (
                      <ExpressionPiece
                        length={normalizedSelection.start}
                        onPlaceCaret={placeCaretFromTap}
                        proportional
                        start={0}
                        style={null}
                      >
                        <Text style={styles.tokenNumber}>{expression.slice(0, normalizedSelection.start)}</Text>
                      </ExpressionPiece>
                    ) : null}
                    {normalizedSelection.hasRange ? (
                      <ExpressionPiece
                        length={normalizedSelection.end - normalizedSelection.start}
                        onPlaceCaret={placeCaretFromTap}
                        proportional
                        start={normalizedSelection.start}
                        style={styles.tokenSelected}
                      >
                        <Text style={styles.tokenNumber}>
                          {expression.slice(normalizedSelection.start, normalizedSelection.end)}
                        </Text>
                      </ExpressionPiece>
                    ) : (
                      <ExpressionCaret colors={colors} fontSize={textMetrics.fontSize} />
                    )}
                    {normalizedSelection.end < expression.length ? (
                      <ExpressionPiece
                        length={expression.length - normalizedSelection.end}
                        onPlaceCaret={placeCaretFromTap}
                        proportional
                        start={normalizedSelection.end}
                        style={null}
                      >
                        <Text style={styles.tokenNumber}>{expression.slice(normalizedSelection.end)}</Text>
                      </ExpressionPiece>
                    ) : null}
                  </>
                ) : (
                  <>
                    {expressionTokenNodes}
                    {expression.length ? null : <Text style={styles.expressionPlaceholder}>{copy.expressionPlaceholder}</Text>}
                  </>
                )}
                {/* 答えは式と同じ行の右端。入りきらなければ次の行へ折り返す。打っている間は薄く、
                    `=` で濃くなり、式をタップすると消える（lib/calculator-answer.ts）。 */}
                {answerPrefix === null ? null : (
                  // 打っている途中の答えを押すと、`=` と同じく確定する。
                  <Pressable accessibilityLabel={`${t("result")} ${answerParts.text}`} onPress={() => { if (answerMode === "live") submitCalculation(); }} style={styles.answer}>
                    <Animated.View style={[styles.answerRow, resultAnimatedStyle]}>
                      <AnswerText
                        isUnitActive={answerUnitSuggestions !== null}
                        onPressUnit={() => {
                          if (answerMode === "live") submitCalculation();
                          setUnitMenu(answerUnitSuggestions ? null : { kind: "answer", expression });
                        }}
                        parts={answerParts}
                        prefix={answerPrefix}
                        style={[styles.answerText, answerMode === "confirmed" && styles.answerTextConfirmed]}
                        styles={styles}
                        unitLabel={baseInputMode === null ? display?.unitLabel ?? "" : ""}
                        unitName={copy.outputUnit}
                      />
                    </Animated.View>
                  </Pressable>
                )}
              </View>
              {/* 式の誤り（次元不一致・使えない単位・ゼロ除算…）は、`=` を押す前から式のすぐ下で説明する。
                  候補より上に置くのは、低い端末で候補と両方が入りきらないときに警告を残すため。 */}
              {lineWarning ? (
                <Animated.View accessibilityLiveRegion="polite" style={[styles.diagnosisWrap, errorAnimatedStyle]}>
                  <IconSymbol name="exclamationmark.triangle.fill" size={13} color={colors.error} />
                  <Text style={styles.diagnosisText}>{lineWarning}</Text>
                </Animated.View>
              ) : null}
              {/* 単位の候補は**編集中の行のすぐ下**に出す（利用者の指示）。入力欄の下に別の帯を置くと、式から
                  離れて何の候補か分かりにくい。中身は計算ノートと共用の UnitRail。 */}
              {baseInputMode !== null ? (
                // 入力中の基数を切り替えるバー。編集中の行の下に置き、読み方の切り替えのチップとは
                // 役割ごと分けている（同じ見た目で「入力が変わる」「表示が変わる」の2通りの意味を
                // 持たせていたのが混乱の原因だった）。押しても値は消えず表記だけ変わる。
                <View style={styles.baseInputBar}>
                  {NUMBER_BASES.map((base) => (
                    <Pressable
                      accessibilityLabel={BASE_META[base].label}
                      key={base}
                      onPress={() => { markUserInteraction(); pressBaseInputChip(base); }}
                      style={({ pressed }) => [styles.baseChip, baseInputMode === base && styles.baseChipActive, pressed && styles.pressed]}
                    >
                      <Text style={[styles.baseChipText, baseInputMode === base && styles.baseChipTextActive]}>{BASE_META[base].label}</Text>
                    </Pressable>
                  ))}
                  <View style={styles.hintSpacer} />
                  {/* 進数入力を抜ける唯一の明示的な出口。= キーと同じく10進の数値へ直してから戻る。 */}
                  <Pressable accessibilityLabel={copy.hintComplete} onPress={toggleBaseInput} style={({ pressed }) => [styles.baseDoneButton, pressed && styles.pressed]}>
                    <Text style={styles.baseDoneText}>{copy.hintComplete}</Text>
                  </Pressable>
                </View>
              ) : null}
              {showUnitRail ? (
                <UnitRail
                  activeSymbol={pinnedUnit ? pinnedUnit.canonical ?? pinnedUnit.text : undefined}
                  categoriesPlacement="below"
                  language={language}
                  onApply={stableApplyUnit}
                  onOpenSearch={stableOpenUnitSearch}
                  state={unitRail}
                  style={styles.lineTools}
                  trailing={baseInputEntry}
                />
              ) : null}
              {answerUnitSuggestions ? (
                <ScrollView contentContainerStyle={styles.conversionRail} horizontal key={conversionUnits.join(",")} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={styles.lineTools}>
                  {answerUnitSuggestions.map((suggestion) => renderUnitChip(suggestion, () => applyTargetUnit(suggestion.unit.symbol), suggestion.unit.symbol === displayUnit))}
                  <Pressable accessibilityLabel={copy.more} onPress={() => openUnitPicker("display")} style={({ pressed }) => [styles.convertMore, pressed && styles.pressed]}>
                    <Text style={styles.convertMoreText}>{copy.more}</Text>
                    <IconSymbol name="chevron.right" size={11} color={colors.primary} />
                  </Pressable>
                </ScrollView>
              ) : null}
              {/* 定数の定義は見つけにくいので、まだ何も計算していないときだけ例を出す。 */}
              {hasTape || expression ? null : (
                <Text numberOfLines={1} style={styles.defineHint}><Text style={styles.defineHintExample}>{DEFINITION_EXAMPLE}</Text>{`  ${copy.defineHint}`}</Text>
              )}
            </Pressable>
            {activeEntry ? <DeleteLineButton colors={colors} label={copy.deleteLine(currentReference)} onPress={() => deleteLine(activeEntry)} styles={styles} /> : null}
          </View>
  );

  return (
    <ScreenContainer className="px-4" containerClassName="bg-background" webContentMaxWidth={WEB_CALCULATOR_MAX_WIDTH}>
      <View style={[styles.screen, isWide && styles.screenWide]}>
        {/* 広告はキーパッドの直上ではなく画面の最上部に置く。下に置くと、数字キーへ伸ばした指の
            すぐ先に「インストール」ボタンが並んで誤タップしやすく、入力欄と結果カードの間に
            割り込んで読む流れも切る（実機で指摘された）。 */}
        <CalculatorBannerAd />
        {googlePlayBar.isVisible ? <GooglePlayBar onDismiss={googlePlayBar.dismiss} /> : null}
        {/* キーパッドの上の空きに置く。`ABC` パネルを開いても重ならないよう、低い画面では帯にする。 */}
        {isWide && windowHeight >= STORE_CARD_MIN_HEIGHT ? <GooglePlayCard style={styles.storeWide} /> : null}
        {isWide && windowHeight < STORE_CARD_MIN_HEIGHT && windowHeight >= STORE_BAR_MIN_HEIGHT ? <GooglePlayBar style={styles.storeWide} /> : null}
        {/* 計算ボックス。1行に1つの計算を上から並べ、いちばん下が入力中の行。行番号は枠の外に出す。
            番号も一緒にスクロールさせるため、枠は ScrollView の下に別に敷く。 */}
        <View style={styles.sheet}>
          <View pointerEvents="none" style={styles.sheetFrame} />
          <ScrollView
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            // 行が増えたとき・パネルが開いて縮んだときも、編集中の行を見せる。
            onContentSizeChange={revealActiveLine}
            onLayout={({ nativeEvent }) => { sheetViewportRef.current.height = nativeEvent.layout.height; revealActiveLine(); }}
            onScroll={({ nativeEvent }) => { sheetViewportRef.current.offset = nativeEvent.contentOffset.y; }}
            scrollEventThrottle={16}
            ref={sheetScrollRef}
            showsVerticalScrollIndicator={false}
            style={styles.sheetScroll}
          >
          {tapeLines.length < history.length ? (
            <Pressable accessibilityRole="button" onPress={() => setLineLimit((current) => current + TAPE_LINE_LIMIT)} style={({ pressed }) => [styles.olderLines, pressed && styles.pressed]}>
              <Text style={styles.olderLinesText}>{copy.olderLines}</Text>
            </Pressable>
          ) : null}
          {tapeLines.map((line) => (line.entry.id === activeId ? currentLine : (
            <PastLine
              activeBase={activeBase}
              colors={colors}
              copy={copy}
              identifiers={sheetIdentifiers}
              key={line.entry.id}
              line={line}
              onDelete={stableDeleteLine}
              onInsertReference={stableInsertText}
              onOpen={stableOpenLine}
              styles={styles}
              valueForm={valueForm}
            />
          )))}
          {activeEntry ? null : currentLine}
          {showNewLineRow ? (
            <Pressable accessibilityLabel={copy.newLine} accessibilityRole="button" onPress={() => { markUserInteraction(); openNewLine(); if (Platform.OS === "web") expressionInputRef.current?.focus(); }} style={[styles.sheetLine, styles.currentLine]}>
              <View style={styles.lineNumber}><Text numberOfLines={1} style={styles.lineNumberText}>{newLineReference}</Text></View>
              <View style={styles.lineBody}><Text style={styles.draftText}>{draft.expression}</Text></View>
            </Pressable>
          ) : null}
          </ScrollView>
            {/* OSのキーボードの受け口。キーパッドには英字が無く、定数名（R = 4.7kΩ）や単位名は
                OSのキーボードでしか打てないので、入力欄そのものは消さずに1×1の透明な要素として
                残す（showSoftInputOnFocus={false} で塞ぐと、その打ち込みができなくなる）。
                値・選択範囲・改行での確定は従来どおりこの TextInput が持ち、見た目だけを
                左のトークン列が担当する。position:absolute なので行の高さには影響しない。
                **表示欄をタップしてもここへはフォーカスしない**（ネイティブでキーボードが
                キーパッドを覆うため。Webだけは物理キーボードのために従来どおり移す）。
                出すのは編集キー行のキーボードキーだけで、その点灯はここの onFocus/onBlur が決める。 */}
            <HiddenExpressionInput
              ref={expressionInputRef}
              caret={pendingSelection}
              value={expression}
              onChangeText={(rawText) => {
                markUserInteraction();
                // 日本語IMEのままだと全角の ｍ・３ が入り式として通らない。受け口で半角に揃える。
                const text = toHalfWidthAscii(rawText);
                // 確定した式の末尾に値を打ち足したら新しい式を始める（キーパッドの pressKey と同じ規則）。
                const appended = text.startsWith(expression) ? text.slice(expression.length) : "";
                if (baseInputMode === null && startsNewExpression(answerMode, appended)) {
                  openNewLine(`${draft.expression}${appended}`);
                  return;
                }
                // 進数入力モード中は入力欄への直接入力・貼り付けも桁だけに絞る。キーパッドと
                // 数学シートを塞いでも、ここが素通りだと確定できない桁が混ざる。
                setExpression(baseInputMode === null ? text : sanitizeBaseInput(text, baseInputMode));
                // OSのキーボード・貼り付けで演算子を入れたときも、キーパッドと同じようにパレットを
                // 「候補」へ戻す。キャレットは onSelectionChange が別に届くので、ここでは
                // 打ち込まれた文字（古い式との差分）の末尾だけを見る。
                if (shouldResetPaletteForInput(expression, text)) resetPalette();
                setFixSelection(null);
                // OSのキーボードから打った時点で「接頭語キーを押した直後」ではなくなる。
                setPrefixEntry(null);
                setError("");
                setNotice("");
              }}
              onSelectionChange={(event) => {
                // ネイティブでは、フォーカスが無いあいだに届くのはこちらが動かした位置の通知だけ。続けて
                // 打つと古い位置が遅れて届くので使わない（余計な描画と、キャレットの逆戻りになる）。
                if (Platform.OS !== "web" && !isKeyboardInputActive) return;
                const next = event.nativeEvent.selection;
                setSelection((current) => (current.start === next.start && current.end === next.end ? current : next));
                // キャレットが記録した位置から離れたら接頭語の記録を捨てる（戻ってきても復活しない）。
                // ここだけは無条件に捨てられない——挿入直後の pendingSelection の反映でもこの
                // ハンドラが呼ばれるので、そのときはまだ有効な記録を消してしまう。
                setPrefixEntry((current) => (prefixEntryStillValid(current, expression, next) ? current : null));
              }}
              onSubmitEditing={() => submitCalculation()}
              onFocus={() => setIsKeyboardInputActive(true)}
              onBlur={() => setIsKeyboardInputActive(false)}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              accessibilityLabel={t("expression")}
              style={styles.hiddenExpressionInput}
            />
          {/* 箱の下端の1行。答えの読み方（箱の中の全行に効く）か、案内を出す。高さは変えない。 */}
          <View style={styles.sheetFooter}>
          {notice ? (
            <View style={styles.noticeRow}>
              <Text style={styles.messageSuccessText}>{notice}</Text>
              {undo?.message === notice ? (
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { void restoreSheet(undo.snapshot); setUndo(null); setNotice(""); }} style={({ pressed }) => pressed && styles.pressed}>
                  <Text style={styles.undoText}>{copy.undo}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : formSwitch ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.formSwitchRail} keyboardShouldPersistTaps="handled">
                {formSwitch}
              </ScrollView>
          ) : resultMode === "incomplete" ? (
            <Text numberOfLines={2} style={styles.emptyResult}>{copy.incompleteHint}</Text>
          ) : null}
          </View>
        </View>

        {/* 式キーボード（計算ノートと共用）。開いているパネル → ツール行 → 関数の行 → キーパッド。「単位」パネルに
            入るのは接頭語キーだけで、単位の候補は編集中の行の下に出す。 */}
        <ExpressionKeyboard
          style={isWide ? styles.keyboardWide : undefined}
          language={language}
          layout={layout}
          tool={keyboardTool}
          onToolChange={setKeyboardTool}
          onKey={stablePressKey}
          onLongPressClear={hasHistory ? requestDeleteAll : undefined}
          onInsert={stableInsertText}
          onPrefix={stablePressKey}
          activePrefix={activePrefix}
          onMoveCaret={stableMoveCaret}
          recall={recall}
          caretRowLeading={caretRowLeading}
          caretAtStart={caretAtStart}
          caretAtEnd={caretAtEnd}
          isKeyDisabled={isKeyDisabledForBaseInput}
          panelsDisabled={baseInputMode !== null}
          constants={keyboardConstants}
          constantActions={constantActions}
          aboveKeypad={baseInputMode === 16 ? (
            // 16進の入力モード中だけ、キーパッド本体の配置は変えずに直上へA〜Fの行を足す。
            <View style={styles.hexKeyRow}>
              {HEX_LETTER_KEYS.map((letter) => (
                <Pressable accessibilityLabel={letter} key={letter} onPress={() => pressKey(letter)} style={({ pressed }) => [styles.hexKey, pressed && styles.pressed]}>
                  <Text style={styles.hexKeyText}>{letter}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          isOsKeyboardActive={isKeyboardInputActive}
          onToggleOsKeyboard={stableToggleKeyboardInput}
        />
      </View>

      <Modal visible={showSamples} transparent animationType="slide" onRequestClose={() => setShowSamples(false)}>{samplesSheet}</Modal>

      <Modal visible={showUnitPicker} transparent animationType="slide" onRequestClose={() => setShowUnitPicker(false)}>
        <View style={styles.modalBackdrop}>
          <View style={sheetStyle}>
            <View style={styles.sheetHeader}>
              <View style={styles.sheetHeaderMain}>
                <Text style={styles.sheetTitle}>{unitPickerMode === "insert" ? copy.insertUnitTitle : copy.outputUnit}</Text>
                <Text style={styles.sheetSubtitle}>{unitPickerMode === "insert" ? copy.pickUnit : copy.compatible}</Text>
              </View>
              <Pressable accessibilityLabel={copy.close} onPress={() => setShowUnitPicker(false)} style={styles.closeHelp}><IconSymbol name="xmark" size={20} color={colors.muted} /></Pressable>
            </View>
            {/* **表示単位を選ぶときは検索欄もカテゴリ行も出さない。** 結果の次元と関係のない単位を
                選んでも `resolveDisplayUnit` が黙って自動へ戻すだけで、選んだことに意味が無い
                （利用者からの指摘）。ここは「同じ次元の単位を読み付きで並べるだけ」に絞り、
                綴りで探す・全カテゴリを辿るのは式へ単位を挿す側（insert）の役目にする。 */}
            {unitPickerMode === "insert" ? (
            <View style={styles.unitSearchWrap}>
              <IconSymbol name="magnifyingglass" size={18} color={colors.muted} />
              <TextInput ref={unitSearchRef} value={unitSearch} onChangeText={(text) => setUnitSearch(toHalfWidthAscii(text))} placeholder={copy.unitSearch} placeholderTextColor={colors.placeholder} autoCapitalize="none" autoCorrect={false} style={styles.unitSearchInput} />
            </View>
            ) : null}
            {unitSearch.trim() ? (
              <View style={[styles.registrationCard, searchedUnitRegistration.status === "unknown" && styles.registrationCardUnknown, searchedUnitRegistration.status === "supported" && styles.registrationCardSupported]}>
                <Text style={styles.registrationCardTitle}>{searchedUnitRegistration.status === "registered" ? copy.registered : searchedUnitRegistration.status === "supported" ? copy.supported : copy.unknown}</Text>
                <Text style={styles.registrationCardHint}>
                  {searchedUnitRegistration.status === "registered"
                    ? `${unitSearchSymbol}${searchedUnitRegistration.matchedAlias ? ` ${copy.aliasNote} ${searchedUnitRegistration.canonical}` : ""} · ${unitGroupLabel(searchedUnitRegistration.group?.id ?? "")}`
                    : searchedUnitRegistration.status === "supported" ? unitSearchSymbol : copy.unknownHint}
                </Text>
                {searchedUnitRegistration.status !== "unknown" ? (
                  <Pressable onPress={() => chooseUnit(searchedUnitRegistration.canonical ?? unitSearchSymbol)} style={({ pressed }) => [styles.useTypedUnitButton, pressed && styles.pressed]}>
                    <Text style={styles.useTypedUnitText}>{copy.use} “{searchedUnitRegistration.canonical ?? unitSearchSymbol}”</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {unitSearch.trim() || unitPickerMode === "display" ? null : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRail}>
                {visibleInputGroups.map((group) => (
                  <Pressable key={group.id} onPress={() => setInputGroupId(group.id)} style={({ pressed }) => [styles.categoryChip, inputGroupId === group.id && styles.categoryChipActive, pressed && styles.pressed]}>
                    <Text style={[styles.categoryChipText, inputGroupId === group.id && styles.categoryChipTextActive]}>{unitGroupLabel(group.id)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalList} keyboardShouldPersistTaps="handled">
              {unitSearch.trim() ? (
                <>
                  <Text style={styles.pickerSectionLabel}>{copy.allCandidates}</Text>
                  {searchSuggestions.length ? (
                    <View style={styles.chips}>{searchSuggestions.map((suggestion) => renderUnitChip(suggestion, () => chooseUnit(suggestion.unit.symbol), pickerChipActive(suggestion.unit.symbol)))}</View>
                  ) : (
                    <View style={styles.emptyState}>
                      <IconSymbol name="magnifyingglass" size={22} color={colors.muted} />
                      <Text style={styles.emptyStateTitle}>{copy.noSearchResults}</Text>
                      <Text style={styles.emptyStateText}>{copy.noSearchResultsHint}</Text>
                    </View>
                  )}
                </>
              ) : (
                <>
                  {/* 表示単位のときは「この結果に合う単位」だけを並べる。式へ挿す単位は結果の
                      次元と無関係なので、そちらはカテゴリ行で選んだグループを出す。 */}
                  {unitPickerMode === "display" ? (
                    compatibleUnitGroups.length ? (
                      compatibleUnitGroups.map((group) => (
                        <View key={group.id} style={styles.pickerGroup}>
                          <Text style={styles.unitGroupLabel}>{unitGroupLabel(group.id)}</Text>
                          <View style={styles.chips}>{visibleGroupUnits(group).map((unitOption) => renderUnitChip({ group, unit: unitOption }, () => chooseUnit(unitOption.symbol), pickerChipActive(unitOption.symbol)))}</View>
                        </View>
                      ))
                    ) : (
                      // 合成次元（`N·m²/C²` など）には名前の付いた単位が無く、
                      // getCompatibleUnitGroups が空になる。押せるものが1つも無い画面に
                      // なるので、理由を出す（SI表記のまま読むのが正解だと伝える）。
                      <View style={styles.emptyState}>
                        <IconSymbol name="info.circle" size={22} color={colors.muted} />
                        <Text style={styles.emptyStateTitle}>{copy.noCompatibleUnits}</Text>
                        <Text style={styles.emptyStateText}>{copy.noCompatibleUnitsHint}</Text>
                      </View>
                    )
                  ) : (
                    <>
                      <Text style={styles.pickerSectionLabel}>{unitGroupLabel(selectedInputGroup.id)}</Text>
                      <View style={styles.chips}>{selectedInputUnits.map((unitOption) => renderUnitChip({ group: selectedInputGroup, unit: unitOption }, () => chooseUnit(unitOption.symbol), pickerChipActive(unitOption.symbol)))}</View>
                    </>
                  )}
                </>
              )}
              {/* Pro のお気に入り単位は「綴りで探す」側（insert）にだけ出す。表示単位の一覧に
                  混ぜると、この結果の次元に合わないお気に入りが並んで選べてしまう
                  （合う単位は上の一覧に既に出ている）。 */}
              {unitPickerMode === "insert" && isPro && favoriteUnits.length ? (
                <View style={styles.favoritePicker}>
                  <Text style={styles.pickerSectionLabel}>PRO</Text>
                  <View style={styles.chips}>{favoriteUnits.map((unit) => <Pressable key={unit} onPress={() => chooseUnit(unit)} style={({ pressed }) => [styles.unitChip, pressed && styles.pressed]}><Text style={styles.unitChipSymbol}>{unit}</Text></Pressable>)}</View>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>



      <Modal visible={Boolean(unitInfo)} transparent animationType="fade" onRequestClose={() => setUnitInfoSymbol(null)}>
        <View style={styles.unitInfoBackdrop}>
          {unitInfo ? <View style={styles.unitInfoSheet}>
            <View style={styles.unitInfoHeader}>
              <View>
                <Text style={styles.cardLabel}>{copy.unitDetails}</Text>
                <Text style={styles.unitInfoSymbol}>{unitInfo.symbol}</Text>
                <Text style={styles.unitInfoTitle}>{unitInfo.name[language]}</Text>
              </View>
              <Pressable accessibilityLabel={copy.close} onPress={() => setUnitInfoSymbol(null)} style={({ pressed }) => [styles.closeHelp, pressed && styles.iconPressed]}>
                <IconSymbol name="xmark" size={20} color={colors.muted} />
              </Pressable>
            </View>
            <Text style={styles.unitInfoSummary}>{unitInfo.summary[language]}</Text>
            <View style={styles.unitInfoFact}>
              <Text style={styles.unitInfoFactLabel}>{copy.siConversion}</Text>
              <Text selectable style={styles.unitInfoFactValue}>{unitInfo.siConversion}</Text>
            </View>
            <View style={styles.unitInfoFact}>
              <Text style={styles.unitInfoFactLabel}>{copy.commonUse}</Text>
              <Text style={styles.unitInfoUsage}>{unitInfo.usage[language]}</Text>
            </View>
            <Pressable onPress={() => setUnitInfoSymbol(null)} style={({ pressed }) => [styles.unitInfoDone, pressed && styles.pressed]}>
              <Text style={styles.unitInfoDoneText}>{copy.close}</Text>
            </Pressable>
          </View> : null}
        </View>
      </Modal>

      <Modal visible={isReady && !hasSeenOnboarding} transparent animationType="fade" onRequestClose={() => void completeOnboarding()}>
        <View style={styles.helpBackdrop}>
          <View style={styles.onboardingSheet}>
            <Text style={styles.onboardingExample}>{onboardingSlides[onboardingStep].example}</Text>
            <Text style={styles.onboardingTitle}>{onboardingSlides[onboardingStep].title}</Text>
            <Text style={styles.onboardingBody}>{onboardingSlides[onboardingStep].body}</Text>
            <View style={styles.onboardingDots}>
              {onboardingSlides.map((slide, index) => (
                <View key={slide.title} style={[styles.onboardingDot, index === onboardingStep && styles.onboardingDotActive]} />
              ))}
            </View>
            <View style={styles.onboardingActions}>
              <Pressable onPress={() => void completeOnboarding()} style={({ pressed }) => [styles.onboardingSkip, pressed && styles.pressed]}>
                <Text style={styles.onboardingSkipText}>{copy.skip}</Text>
              </Pressable>
              <Pressable
                onPress={() => (isLastOnboardingSlide ? void completeOnboarding() : setOnboardingStep((step) => step + 1))}
                style={({ pressed }) => [styles.onboardingNext, pressed && styles.pressed]}
              >
                <Text style={styles.onboardingNextText}>{isLastOnboardingSlide ? copy.getStarted : copy.next}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* グローバル定数の編集シート。**ライブラリタブと同じ部品**（フォームを2つ持つと、
          片方にだけ入る改良が必ず生まれる）。削除はシートの中から。

          **一度も開いていない間はマウントしない。** 閉じている Modal でも JSX の中身は親の
          レンダーで評価されるので、置きっぱなしにすると式を1文字打つたびにシートの単位レールと
          キーパッドの要素まで作り直すことになる（閉じた Modal の中身を useMemo で括っているのと
          同じ事情）。一度開いたあとは残すので、閉じるときのスライドアウトはそのまま出る。 */}
      {constantSheetSession > 0 ? (
        <ConstantEditorSheet
          key={constantSheetSession}
          visible={constantSheetVisible}
          language={language}
          locale={locale}
          unitSystem={unitSystem}
          resultDigits={resultDigits}
          constant={editingConstant}
          constants={constants}
          // 開いていた記号を渡すと改名になる（`upsertConstant` が1回の書き込みで古い名前を
          // 片付ける）。**「保存してから removeConstant」の2手で書かないこと**——理由は
          // `upsertConstant` の型のコメントを参照。CodeRabbitが#81で改名が複製になるのを
          // 検出し、2手の直し方を試したところ今度は新しい名前の方が消えた。
          onSave={(symbol, value) => upsertConstant(symbol, value, constantSheetSymbol ?? undefined)}
          onDelete={async (symbol) => {
            await removeConstant(symbol);
            setConstantSheetVisible(false);
          }}
          onClose={() => setConstantSheetVisible(false)}
        />
      ) : null}

      <ConfirmDialog
        visible={confirmDeleteAll}
        title={copy.deleteAllTitle}
        message={copy.deleteAllMessage(history.length)}
        cancelLabel={t("cancel")}
        confirmLabel={copy.deleteAllConfirm}
        destructive
        onCancel={() => setConfirmDeleteAll(false)}
        onConfirm={() => {
          setConfirmDeleteAll(false);
          deleteAllLines();
        }}
      />
      <ConfirmDialog
        visible={pendingSample !== null}
        title={copy.sampleConfirmTitle}
        message={copy.sampleConfirmMessage}
        cancelLabel={t("cancel")}
        confirmLabel={copy.sampleConfirmButton}
        destructive
        onCancel={() => setPendingSample(null)}
        onConfirm={() => {
          if (pendingSample) applySample(pendingSample);
          setPendingSample(null);
        }}
      />
    </ScreenContainer>
  );
}

const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });
const WIDE_KEYBOARD_WIDTH = 380;
const STORE_CARD_MIN_HEIGHT = 740;
const STORE_BAR_MIN_HEIGHT = 560;

type CalculatorStyles = ReturnType<typeof createStyles>;

// 式と答えの文字は、どの種別も textMetrics を使う。1つでもずれると、同じ行の中でベースラインが食い違う。
const createStyles = (colors: ThemeColorPalette, layout: CalculatorLayout, textMetrics: TextMetrics) => StyleSheet.create(scaleFontSizes({
  // 画面全体を一枚に収め、縦スクロールを起こさない構成にする。
  screen: { flex: 1, gap: layout.screenGap, paddingBottom: layout.screenPaddingBottom, paddingTop: 2 },
  screenWide: { flexDirection: "row", gap: 16, paddingTop: 12 },
  // キーパッドは下端にそろえる。開くパネルの行数が変わっても、キーの位置が動かない。
  // 定数が多いとパネルが伸びてストアの案内に届く。そのときはキーの側を上に見せる。
  keyboardWide: { alignSelf: "flex-end", backgroundColor: colors.background, width: WIDE_KEYBOARD_WIDTH },
  storeWide: { marginTop: 0, position: "absolute", right: 0, top: 12, width: WIDE_KEYBOARD_WIDTH },

  // 計算ボックス。余った縦はすべてここへ回る。
  sheet: { flexBasis: 0, flexGrow: 1, flexShrink: 1, minHeight: layout.sheetMinHeight + layout.sheetFooterHeight },
  sheetFrame: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 14, borderWidth: 1, bottom: 0, left: LINE_NUMBER_WIDTH, position: "absolute", right: 0, top: 0 },
  sheetScroll: { flex: 1, marginVertical: 1 },
  sheetContent: { flexGrow: 1, paddingVertical: 3 },
  sheetLine: { flexDirection: "row" },
  // 残りの高さを全部受け持ち、下の余白を押しても入力中の行にカーソルが来るようにする。
  currentLine: { flexGrow: 1 },
  lineNumber: { paddingTop: 2, width: LINE_NUMBER_WIDTH },
  lineNumberText: { color: colors.muted, fontFamily: mono, fontSize: 11, lineHeight: textMetrics.lineHeight },
  lineNumberCurrent: { color: colors.caret, fontWeight: "700" },
  lineBody: { flex: 1, paddingHorizontal: 10, paddingVertical: 2 },
  lineDivider: { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  olderLines: { alignItems: "center", marginLeft: LINE_NUMBER_WIDTH, paddingVertical: 6 },
  olderLinesText: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  lineDelete: { alignItems: "center", paddingTop: (textMetrics.lineHeight - 10) / 2, width: LINE_DELETE_WIDTH },
  lineFailed: { color: colors.error, fontSize: 12, lineHeight: textMetrics.lineHeight, marginLeft: "auto", paddingLeft: 10 },
  draftText: { color: colors.muted, fontFamily: mono, fontSize: textMetrics.fontSize, lineHeight: textMetrics.lineHeight },
  defineHint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  defineHintExample: { color: colors.warning, fontFamily: mono, fontWeight: "700" },
  // 入力欄そのもの。中身は色分けしたトークン列で、TextInput ではない。
  expressionDisplay: { justifyContent: "flex-start" },
  // OSのキーボードの受け口。opacity:0 の1×1で置き、行の高さには影響させない。
  // display:none や width:0 にはしない（フォーカスできなくなり、文字入力の経路が消える）。
  hiddenExpressionInput: { height: 1, left: 0, opacity: 0, position: "absolute", top: 0, width: 1 },
  // 式のどこが数値・単位・未登録なのかを一目で見分けられるようにする。
  expressionTokens: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", rowGap: 2 },
  // 入力例は「大」だと幅360dpで折り返して空の行が3行ぶんになるので、「標準」で止める。
  expressionPlaceholder: { color: colors.placeholder, fontFamily: mono, fontSize: Math.min(textMetrics.fontSize, CALCULATOR_TEXT_METRICS.standard.fontSize), fontWeight: "600", lineHeight: textMetrics.lineHeight },
  tokenNumber: { color: colors.foreground, fontFamily: mono, fontSize: textMetrics.fontSize, fontWeight: "600", lineHeight: textMetrics.lineHeight },
  // 単位は数値と一目で見分けられるように、文字色だけでなく薄い下地も敷く（明るいテーマでは
  // primary と foreground のコントラスト差だけでは弱かった）。**左右のpadding・marginは足さないこと**——
  // ExpressionPiece はタップ位置を「要素の幅に対する割合 × 文字数」で何文字目かに直すので、
  // 文字の幅と要素の幅がずれるとキャレットが打った場所と違う位置に入る。
  tokenUnit: { backgroundColor: colors.primarySurface, borderRadius: 4, color: colors.primary, fontFamily: mono, fontSize: textMetrics.fontSize, fontWeight: "700", lineHeight: textMetrics.lineHeight },
  tokenIdentifier: { color: colors.warning, fontFamily: mono, fontSize: textMetrics.fontSize, fontWeight: "600", lineHeight: textMetrics.lineHeight },
  tokenOperator: { color: colors.muted, fontFamily: mono, fontSize: textMetrics.fontSize, fontWeight: "600", lineHeight: textMetrics.lineHeight },
  // 範囲選択はキャレットではなく帯で示す（選択中はどこに挿入されるかではなく「何が置き換わるか」が要点）。
  // 単位の下地より濃くして、単位の上に帯が掛かっていることが分かるようにする。
  tokenSelected: { backgroundColor: colors.primaryBorder },
  // 選択の帯の中では単位の下地を消す。残すと帯の上に単位の色が重なって、どこを選んでいるのかが
  // 単位だけ読み取れなくなる。文字色も帯の上で読める濃さ（primaryStrong）にする——ダークテーマの
  // 単位の色（primary）を帯（primaryBorder）に載せるとコントラストが3:1を割る。
  tokenSelectedText: { backgroundColor: "transparent", color: colors.primaryStrong },
  // 答え。marginLeft: auto で右端へ寄せ、式と同じ行に入らなければ折り返しで次の行の右端に来る。
  // 薄い・濃いは色だけで変える（大きさや太さを変えると `=` を押した瞬間に折り返しが変わる）。
  answer: { alignItems: "flex-start", flexDirection: "row", marginLeft: "auto", maxWidth: "100%", paddingLeft: 10 },
  answerText: { color: colors.placeholder, flexShrink: 1, fontFamily: mono, fontSize: textMetrics.fontSize, fontWeight: "700", lineHeight: textMetrics.lineHeight },
  answerTextPast: { color: colors.primary },
  answerTextConfirmed: { color: colors.primaryStrong },
  answerRow: { alignItems: "flex-start", flexDirection: "row", flexShrink: 1 },
  answerUnit: { backgroundColor: colors.primarySurface, borderRadius: 4, flexShrink: 0, marginLeft: 6, paddingHorizontal: 3 },
  answerUnitText: { flexShrink: 0 },
  unitActive: { backgroundColor: colors.primaryFill },
  unitActiveText: { color: colors.onPrimary },
  unknownActive: { backgroundColor: colors.error },
  unknownActiveText: { color: colors.surface },
  answerExponent: { flexShrink: 0, fontSize: Math.round(textMetrics.fontSize * 0.67), lineHeight: Math.round(textMetrics.fontSize * 0.78) },
  tokenUnknownWrap: { alignItems: "center", backgroundColor: colors.errorSurface, borderColor: colors.errorBorder, borderRadius: 5, borderWidth: 1, flexDirection: "row", gap: 2, paddingHorizontal: 3 },
  tokenUnknown: { color: colors.error, fontFamily: mono, fontSize: textMetrics.fontSize, fontWeight: "700", lineHeight: textMetrics.lineHeight, textDecorationLine: "underline" },

  // カテゴリ一覧（開いているときだけ）と候補レールのまとまり。キーパッドの直上に置くときは
  // 編集キー・接頭語キーの行と同じリズムで下に余白を取る。
  // レール先頭のカテゴリチップ。幅を取りすぎると候補を並べる場所が無くなるので上限を切り、
  // 上下2段とも1行に固定する（訳語が長い言語のカテゴリ名でレールが折れないように）。
  // 単位パレットのカテゴリ行。レールのすぐ上に置くので、上下の余白は最小にする
  // （ここで増やしたぶんだけキーパッドがタブバーへ近づく）。

  unitChip: { alignItems: "center", backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder, borderRadius: 10, borderWidth: 1, minWidth: 46, paddingHorizontal: 9, paddingVertical: 4 },
  unitChipActive: { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill },
  unitChipSymbol: { color: colors.primary, fontFamily: mono, fontSize: 13, fontWeight: "800" },
  unitChipSymbolActive: { color: colors.onPrimary },
  unitChipName: { color: colors.muted, fontSize: 9, maxWidth: 92 },
  unitChipNameActive: { color: colors.onPrimary },


  // 単位の候補（打っている間）と表示単位（`=` の後）が入れ替わる場所。高さが違うと枠が伸び縮みする。
  noticeRow: { alignItems: "center", flexDirection: "row", gap: 12, justifyContent: "space-between" },
  undoText: { color: colors.primary, fontSize: 13, fontWeight: "800" },
  cardLabel: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" },
  iconButton: { alignItems: "center", backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderRadius: 9, borderWidth: 1, height: layout.keyRowMinHeight, justifyContent: "center", width: 30 },
  // 答えが並ぶ右端に寄せる。
  sheetFooter: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, height: layout.sheetFooterHeight, justifyContent: "center", marginLeft: LINE_NUMBER_WIDTH, paddingHorizontal: 8 },
  formSwitchRail: { alignItems: "center", flexGrow: 1, justifyContent: "flex-end" },
  formSwitch: { backgroundColor: colors.surfaceSecondary, borderRadius: 8, flexDirection: "row", padding: 2 },
  formOption: { alignItems: "center", borderRadius: 6, justifyContent: "center", minHeight: 24, minWidth: 40, paddingHorizontal: 10 },
  formOptionActive: { backgroundColor: colors.primaryFill },
  formOptionText: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  formOptionTextActive: { color: colors.onPrimary },
  emptyResult: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  diagnosisWrap: { alignItems: "flex-start", flexDirection: "row", gap: 5, marginBottom: 2, marginTop: 2 },
  diagnosisText: { color: colors.error, flex: 1, fontSize: 12, fontWeight: "600", lineHeight: 16 },

  // 結果のすぐ下で単位を切り替えられるようにする。
  lineTools: { flexGrow: 0, marginBottom: 3, marginTop: 4 },
  conversionRail: { alignItems: "center", gap: 6, paddingRight: 4 },
  convertMore: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.primaryBorder, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 2, minHeight: 30, paddingHorizontal: 8 },
  convertMoreText: { color: colors.primary, fontSize: 11, fontWeight: "800" },

  // 単位比較表（チップ列を縦に開いたもの）。デフォルト折りたたみのトグルと、開いたときの行一覧。

  // 基数チップは単位チップ（convertChip、primary系）とは別の色にして、単位換算ではなく
  // 「表記の分類」であることを読ませる（tokenIdentifierと同じくwarning系を分類の色として使う）。
  baseChipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  // 入力欄の直下に出す基数バー。チップ自体は結果カードと同じ見た目を使い、置き場所で役割を分ける。
  baseInputBar: { flexDirection: "row", gap: 6, marginBottom: 3, marginTop: 6 },
  // KaTeXの分数は分子・分母が行ボックスの外へはみ出すので、分数のときだけ余白を足す。
  // 丸める前の値の併記。結果の値より明らかに小さく・淡くして、主役が丸めた値であることを保つ。
  baseEntryButton: { alignItems: "center", backgroundColor: colors.warningSurface, borderColor: colors.warningBorder, borderRadius: 16, borderWidth: 1, height: 32, justifyContent: "center", paddingHorizontal: 11 },
  baseEntryText: { color: colors.warning, fontFamily: mono, fontSize: 13, fontWeight: "800" },
  baseDoneButton: { alignItems: "center", backgroundColor: colors.primaryFill, borderRadius: 9, height: 30, justifyContent: "center", paddingHorizontal: 12 },
  baseDoneText: { color: colors.onPrimary, fontSize: 11, fontWeight: "800" },
  hintSpacer: { flex: 1 },
  baseChip: { backgroundColor: colors.surface, borderColor: colors.warningBorder, borderRadius: 9, borderWidth: 1, justifyContent: "center", minHeight: 30, paddingHorizontal: 10 },
  baseChipActive: { backgroundColor: colors.warningSurface, borderColor: colors.warning },
  baseChipText: { color: colors.muted, fontFamily: mono, fontSize: 12, fontWeight: "800" },
  baseChipTextActive: { color: colors.warning, fontWeight: "800" },


  messageSuccessText: { color: colors.success, fontSize: 12, lineHeight: 17 },

  // サンプルは二次的な導線として控えめに（surfaceSecondary系のまま、アイコンを添えるためrowにする）。
  toolButton: { alignItems: "center", backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 5, flexShrink: 1, justifyContent: "center", minHeight: layout.keyRowMinHeight, paddingHorizontal: 9 },
  toolButtonText: { color: colors.primary, fontSize: 12, fontWeight: "800" },

  // 数学・進数はキーパッドの一部に見せたいので、primarySurface系の色使いにする。

  // 画面幅に関係なく必ず4列で並ぶよう、25%幅のセルに収める。
  // 進数入力モードでその基数の桁として使えないキー・演算子キーを薄く見せる（押せないことを示す）。
  keyDisabled: { opacity: 0.35 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.97 }] },
  iconPressed: { opacity: 0.55 },
  cardPressed: { opacity: 0.7 },

  sampleRow: { backgroundColor: colors.background, borderColor: colors.border, borderRadius: 11, borderWidth: 1, gap: 3, paddingHorizontal: 11, paddingVertical: 10 },
  sampleRowActive: { backgroundColor: colors.primarySurface, borderColor: colors.primary },
  sampleHeader: { alignItems: "center", flexDirection: "row", gap: 6 },
  sampleTitle: { color: colors.foreground, flex: 1, fontSize: 13, fontWeight: "800" },
  sampleDescription: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  // 式は行を独占させる（以前は右半分に押し込んで numberOfLines={1} だったため、
  // `2 × 25m × 16A × 0.0175Ω*mm²/m ÷ 2.5mm²` のような長い式が途中で切れて何の計算か読めなかった）。
  sampleExpression: { color: colors.primary, fontFamily: mono, fontSize: 12, fontWeight: "700", marginTop: 1 },
  sampleTarget: { color: colors.muted, flexShrink: 0, fontFamily: mono, fontSize: 11 },

  unitSearchWrap: { alignItems: "center", backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderRadius: 12, borderWidth: 1, flexDirection: "row", marginTop: 4, minHeight: 45, paddingHorizontal: 12 },
  unitSearchInput: { color: colors.foreground, flex: 1, fontSize: 14, marginLeft: 8, paddingVertical: 9 },
  categoryRail: { gap: 7, paddingBottom: 2, paddingTop: 10 },
  // サンプルのシート用。一覧だけが伸び縮みし、チップ行はシートの下端に貼り付いたまま動かない。
  sampleList: { flexShrink: 1 },
  sampleListContent: { gap: 8, paddingBottom: 6, paddingTop: 2 },
  sampleCategoryRail: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: "row", flexGrow: 0, flexShrink: 0, flexWrap: "wrap", gap: 6, paddingBottom: 2, paddingTop: 9 },
  // 折り返しで9件を全部見せるぶん、チップ自体は単位ピッカーのものより一回り小さくする
  // （独語のラベルは長く、既定の大きさだと4行になって一覧の見える件数が半分になる）。
  sampleCategoryChip: { paddingHorizontal: 10, paddingVertical: 6 },
  sampleCategoryChipText: { fontSize: 11 },
  categoryChip: { backgroundColor: colors.surfaceSecondary, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 7 },
  categoryChipActive: { backgroundColor: colors.primaryFill },
  categoryChipText: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  categoryChipTextActive: { color: colors.onPrimary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 5 },
  unitGroupLabel: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  favoritePicker: { backgroundColor: colors.warningSurface, borderColor: colors.warningBorder, borderRadius: 12, borderWidth: 1, marginTop: 6, padding: 10 },


  // 16進入力モード専用の小さめのA〜F行。キーパッド本体
  // （styles.keypad/key）はここでは一切変えない。
  // 編集キーは hexKeyRow と同じ「等幅で横に並べる」形。数と演算子のキーパッドとは役割が違うので
  // 面ではなく枠だけの見た目にして、キーパッド本体（styles.key）と見分けが付くようにする。
  // 高さと余白は詰めてある。2行足すと 360×640 の端末でキーパッド下段がタブバーに潜るため
  // （変更前も下段は既に際どく、行を足すぶんはここで取り戻している）。
  // 高さは2行ぶんで8px詰めてある（32→30・余白6→4）。単位パレットのカテゴリ行を足したぶん、
  // 縮むのは過去の計算を積む場所なので、その分をここから返す。
  // これ以上詰めると押しやすさ（最小タップ高）を割るので、行を足すときは別の場所から取ること。
  // 接頭語は「単位の文字」なので、単位チップと同じ面の色にして編集キー（枠だけ）と区別する。
  // 数学は文字数が多いので、他の編集キーより少し広く取る（アイコンは外した。1行に収めるため）。
  // minWidth: 0 が無いと、内容幅が flex の割り当てより大きい言語で行からはみ出す。
  hexKeyRow: { flexDirection: "row", gap: layout.keyRowGap, marginTop: layout.keyRowGap },
  hexKey: { alignItems: "center", backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder, borderRadius: 8, borderWidth: 1, flex: 1, justifyContent: "center", minHeight: layout.keyRowMinHeight },
  hexKeyText: { color: colors.primary, fontFamily: mono, fontSize: 13, fontWeight: "800" },


  modalBackdrop: { backgroundColor: colors.overlay, flex: 1, justifyContent: "flex-end" },
  // paddingBottom は呼び出し側（sheetStyle）が safe area の下端を足して上書きする。
  // maxHeight の "86%" は SHEET_MAX_HEIGHT_RATIO と同じ値にすること（キーボードが出ている間は
  // sheetStyle がその比から実測のキーボード高さを引いた数値で上書きする）。
  compactSheet: { ...webMaxWidth(WEB_SHEET_MAX_WIDTH), backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "86%", paddingBottom: SHEET_PADDING_BOTTOM, paddingHorizontal: 18, paddingTop: 12 },
  sheetHeader: { alignItems: "flex-start", flexDirection: "row", justifyContent: "space-between", marginBottom: 10 },
  sheetTitle: { color: colors.foreground, fontSize: 20, fontWeight: "800" },
  sheetHeaderMain: { flex: 1, paddingRight: 10 },
  sheetSubtitle: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  modalList: { gap: 8, paddingBottom: 18, paddingTop: 10 },
  registrationCard: { backgroundColor: colors.successSurface, borderColor: colors.successBorder, borderRadius: 12, borderWidth: 1, marginTop: 9, padding: 10 },
  registrationCardSupported: { backgroundColor: colors.warningSurface, borderColor: colors.warningBorder },
  registrationCardUnknown: { backgroundColor: colors.errorSurface, borderColor: colors.errorBorder },
  registrationCardTitle: { color: colors.foreground, fontSize: 12, fontWeight: "800" },
  registrationCardHint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 3 },
  useTypedUnitButton: { alignSelf: "flex-start", backgroundColor: colors.surface, borderColor: colors.primaryBorder, borderRadius: 8, borderWidth: 1, marginTop: 8, paddingHorizontal: 9, paddingVertical: 6 },
  useTypedUnitText: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  pickerSectionLabel: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 0.4, textTransform: "uppercase" },
  emptyState: { alignItems: "center", backgroundColor: colors.surfaceSecondary, borderRadius: 14, gap: 4, marginTop: 6, paddingHorizontal: 20, paddingVertical: 26 },
  emptyStateTitle: { color: colors.foreground, fontSize: 13, fontWeight: "800", marginTop: 6, textAlign: "center" },
  emptyStateText: { color: colors.muted, fontSize: 11, lineHeight: 16, textAlign: "center" },
  pickerGroup: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9 },

  helpBackdrop: { alignItems: "center", backgroundColor: colors.overlay, flex: 1, justifyContent: "center", padding: 24 },
  closeHelp: { alignItems: "center", backgroundColor: colors.surfaceSecondary, borderRadius: 16, height: 32, justifyContent: "center", width: 32 },

  onboardingSheet: { ...webMaxWidth(WEB_DIALOG_MAX_WIDTH), backgroundColor: colors.surface, borderRadius: 22, padding: 22, width: "100%" },
  onboardingExample: { alignSelf: "flex-start", backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder, borderRadius: 10, borderWidth: 1, color: colors.primary, fontFamily: mono, fontSize: 13, fontWeight: "800", paddingHorizontal: 10, paddingVertical: 5 },
  onboardingTitle: { color: colors.foreground, fontSize: 21, fontWeight: "800", marginTop: 16 },
  onboardingBody: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8 },
  onboardingDots: { flexDirection: "row", gap: 6, justifyContent: "center", marginTop: 22 },
  onboardingDot: { backgroundColor: colors.border, borderRadius: 3, height: 6, width: 6 },
  onboardingDotActive: { backgroundColor: colors.primary, width: 18 },
  onboardingActions: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 20 },
  onboardingSkip: { paddingVertical: 10 },
  onboardingSkipText: { color: colors.muted, fontSize: 13, fontWeight: "700" },
  onboardingNext: { backgroundColor: colors.primaryFill, borderRadius: 11, paddingHorizontal: 22, paddingVertical: 12 },
  onboardingNextText: { color: colors.onPrimary, fontSize: 14, fontWeight: "800" },

  unitInfoBackdrop: { alignItems: "center", backgroundColor: colors.overlay, flex: 1, justifyContent: "center", padding: 24 },
  unitInfoSheet: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 20, borderWidth: 1, maxWidth: 520, padding: 20, width: "100%" },
  unitInfoHeader: { alignItems: "flex-start", flexDirection: "row", justifyContent: "space-between" },
  unitInfoSymbol: { color: colors.primary, fontFamily: mono, fontSize: 26, fontWeight: "800" },
  unitInfoTitle: { color: colors.foreground, fontSize: 18, fontWeight: "800", marginTop: 2 },
  unitInfoSummary: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 13 },
  unitInfoFact: { backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder, borderRadius: 11, borderWidth: 1, marginTop: 14, padding: 12 },
  unitInfoFactLabel: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 0.4, textTransform: "uppercase" },
  unitInfoFactValue: { color: colors.foreground, fontFamily: mono, fontSize: 14, fontWeight: "700", marginTop: 4 },
  unitInfoUsage: { color: colors.foreground, fontSize: 13, lineHeight: 19, marginTop: 4 },
  unitInfoDone: { alignItems: "center", backgroundColor: colors.primaryFill, borderRadius: 11, marginTop: 18, paddingVertical: 12 },
  unitInfoDoneText: { color: colors.onPrimary, fontWeight: "700" },
}, layout.fontFactor));

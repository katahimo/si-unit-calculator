import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  type PressableProps,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CALCULATOR_BANNER_HEIGHT, CalculatorBannerAd } from "@/components/ads/calculator-banner-ad";
import { ScreenContainer } from "@/components/screen-container";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ConstantEditorSheet } from "@/components/ui/constant-editor-sheet";
import { LatexView } from "@/components/ui/latex-view";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { ExpressionKeyboard } from "@/components/ui/expression-keyboard";
import { type ThemeColorPalette } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { useAds } from "@/lib/ads-provider";
import { isSampleCategoryVisible, isUnitGroupVisible, isUnitVisible, visibleUnits } from "@/lib/advanced-display";
import { resolveSheetKeyboardLayout, SHEET_PADDING_BOTTOM } from "@/lib/sheet-layout";
import { resolveCalculatorLayout, scaleFontSizes, type CalculatorLayout } from "@/lib/calculator-layout";
import { PREFIX_KEYS, type KeyboardTool } from "@/lib/expression-keyboard";
import { toHalfWidthAscii } from "@/lib/fullwidth-input";
import { buildCaretPreview, normalizeSelection } from "@/lib/expression-caret";
import { findExactValue, isTerminatingDecimalFraction } from "@/lib/exact-value";
import { inferSignificantDigits, significantDigitsAfterConversion, toScientificNotation, toSignificantDecimal } from "@/lib/significant-figures";
import { useCalculatorStore } from "@/lib/calculator-store";
import { diagnoseCalculatorInput, evaluateCalculatorInput, isDiagnosableInputError } from "@/lib/calculator-input";
import { resolveDisplayUnit } from "@/lib/display-unit";
import { resolveStartupExpression } from "@/lib/calculator-startup-expression";
import { UnitRail } from "@/components/ui/unit-rail";
import { useUnitRail } from "@/hooks/use-unit-rail";
import { exportCalculationHistory } from "@/lib/calculation-export";
import { useGlobalSettings } from "@/lib/global-settings";
import { historyToAutoConstants } from "@/lib/history-auto-constants";
import { localizedText, type AppLanguage } from "@/lib/i18n";
import { BASE_META, canRepresentInBase, canSwitchBaseInput, formatInBaseParts, isBaseDigitAllowed, NUMBER_BASES, parseBaseInput, reinterpretBaseInput, sanitizeBaseInput, type NumberBase } from "@/lib/number-base";
import { getCalculatorQuickShortcut } from "@/lib/quick-shortcuts";
import { usePro } from "@/lib/revenuecat-provider";
import { buildUnitComparisonRows } from "@/lib/unit-comparison";
import { UnitError, unitErrorMessage } from "@/lib/unit-errors";
import { getUnitExplanation } from "@/lib/unit-explanations";
import UnitCalculatorWidget from "@/widgets/UnitCalculatorWidget";
import { SAMPLE_CALCULATIONS, SAMPLE_CATEGORIES, type SampleCalculation } from "@/lib/sample-calculations";
import { orderSampleCategoriesForLanguage, orderSamplesForLanguage } from "@/lib/locale-relevance";
import { unitExamplesFromHistory } from "@/lib/unit-context-suggestions";
import {
  analyzeExpression,
  hasDivisionOperator,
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
import { formatTimeBreakdown } from "@/lib/time-breakdown";
import { convertQuantity, displayDigitsRoundedFrom, formatDimension, formatNumberForLocale, formatQuantity, getCompatibleUnitGroups, getGroupUnitsForSystem, getRegionalUnits, getUnitRegistration, isDimensionless, UNIT_GROUPS, type UnitGroup, type UnitOption } from "@/lib/units";

// 「全消し」の要望に対応するため、従来は空セルのプレースホルダだった最下段（"0"と"="の間）に
// ⌫（一文字削除）を動かし、空いた最上段の右端（従来⌫があった場所）にACを置く。
// AC（全消去・元に戻せない）は"="からできるだけ離し、逆に押し間違えても被害が小さい⌫の方を
// "="の隣に残すことで、誤爆したときの実害を最小にする配置にしている。
// 一般的な電卓（iOS・Android）と関数電卓（Casio fx 系）に共通する並びに揃えてある。
// 5列4段。**キーの数は20のまま変わらず、段が1つ減るので縦が42pxぶん縮む**（キーパッド直上に
// 足した編集キー・接頭語の2行と釣り合う）。
//
//   7 8 9 ⌫ AC     ⌫ と AC は隣同士で右上（以前は AC が右上・⌫ が下段の数字の並びに混在）
//   4 5 6 ÷ ×      演算子は数字の右に2×2のひとかたまり。**列で見ると ÷ × − + の順**で、
//   1 2 3 − +      これは iOS の演算子列を縦に読んだ順と同じ（以前は ÷ だけ別の列にあった）
//   0 . ( ) =      0 は 1 の真下、= は右下（どちらもどの電卓でも同じ位置）
//
// カーソルキー（`<` `>`）はキーパッドに入れず編集キーの行に置いたまま。関数電卓でも
// カーソルは数字キーの外の別クラスタなので、ここへ入れて5段に戻す方が不自然になる。
// 結果の見せ方。小数を先頭にする（分数・π や科学表記で出せる値の方が少ないため、既定は常に小数）。
// exact・scientific は出せるときだけチップを並べる（押しても何も変わらないボタンを作らない）。
// 結果の値の読み方。significant（有効数字で丸めた小数）は decimal と別物で、`0.9` に対して
// `0.90` のように**末尾の0を保った**桁を出す。scientific は 10のべきへ直した形。
const VALUE_FORMS = ["decimal", "significant", "exact", "scientific"] as const;
type ValueForm = (typeof VALUE_FORMS)[number];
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

// 空状態の結果カードに置く「まず1つ試す」式。サンプルシート（SAMPLE_CALCULATIONS）の縮約版ではなく、
// このアプリの売り（オームの法則で電圧が求まる・答えが読みやすい接頭語で返る・速さ×時間が距離になる・
// 定数を定義して後の式で使える）を1タップずつで見せるための固定4件。表示単位は指定せず、表示単位の
// 自動選択（lib/display-unit.ts）に任せる（1 V / 2.55 mA / 90 km になることが、そのまま自動選択のデモになる）。
// 4件目の定数定義は、かつて「?」のヘルプにしか書かれていなかった唯一の情報。ヘルプは開いても
// 入力欄へ繋がらない読み物だったので、そのままタップで試せるこの列へ移した。
const QUICK_START: { id: string; expression: string; hintKey: "quickStartOhmsLaw" | "quickStartCurrent" | "quickStartDistance" | "quickStartDefine" }[] = [
  { id: "ohms_law", expression: "1kΩ × 1mA", hintKey: "quickStartOhmsLaw" },
  { id: "current", expression: "12V / 4.7kΩ", hintKey: "quickStartCurrent" },
  { id: "distance", expression: "60km/h × 90min", hintKey: "quickStartDistance" },
  { id: "define", expression: "R = 4.7kΩ", hintKey: "quickStartDefine" },
];
// 進数入力モード中に押せてはいけないキー（演算子・小数点・括弧）。16進の桁のまま演算に入ると
// 評価器が解釈できないため、まず = で10進へ確定させてから通常の式に組み込む運用にする。
const BASE_INPUT_DISABLED_KEYS = ["(", ")", "÷", "×", "-", "+", "."];
// キーパッドだけで式を組み立てられるようにするための編集キー（キャレット移動と、べき乗まわり）。
// 入力欄をタップするとOSのキーボードが上がってキーパッドがほぼ隠れてしまうので、
// 入力欄を触らずに済む範囲を広げる。^ は数学シートにしか無く、しかも上級モード限定だった。
// 上付きの ² ³ は normalize が ^2 / ^3 へ書き換えるので ^ を打つのと同じ結果になる
// （lib/units.ts。単位に付けば m² のように単位の指数としても解決する）。
// ×10ⁿ は押すと ×10^ が入る。科学表記は単位を続けて書けるので括弧は要らない（3×10^8m/s）。
// ラベルは電卓の慣例に揃える（x² / x³ / xʸ）。上付き数字だけを置くと字面が小さすぎて
// 何のキーか分からず、「^」単体も打つ記号としては読めても「べき乗」には見えない。
// SI接頭語のキー。単位の英字はキーパッドに無く、レールに出る候補（kΩ・mA…）で足りない組み合わせ
// （MΩ・nF・GPa など）はOSのキーボードを出さないと打てなかった。押すと接頭語1文字が入り、
// **その直後にレールがその接頭語で始まる単位を候補に出す**（lib/unit-input.ts の綴り一致優先）。
// マイクロはマイクロ記号 µ(U+00B5)。ギリシャ小文字の μ(U+03BC) は定数名用で別コードポイント。
// 範囲はピコ〜ギガに絞る（この電卓が扱う電気・機械の量はこの間に収まる）。
const isPrefixKey = (key: string) => (PREFIX_KEYS as readonly string[]).includes(key);

/**
 * 結果の値をKaTeXで描くときの共通ラッパ。
 *
 * KaTeXの既定の字体は Computer Modern（明朝＝セリフ体）なので、`小数` から `厳密値`・`10ⁿ` へ
 * 切り替えると同じ数値なのに数字の字体だけが変わって見えていた。`\mathsf` を掛けると数字は
 * KaTeX_SansSerif（ゴシック体）で組まれ、アプリの他の表示と字面が揃う。
 *
 * 記号は `\mathsf` の対象外で、KaTeXが数式用の字体を保つ（π は mathnormal のまま、√・×・≈ も
 * 変わらない）。**これは都合が良い**: 字体を変えるのは数字だけで、記号の字幅は元のままなので
 * 分数の横棒・根号の伸縮といったKaTeXの寸法計算が崩れない。CSSで `.katex` のフォントを
 * 上書きする方法にしないのはこのため（あちらは全グリフの字幅が変わって組みが崩れる）。
 *
 * さらに `LatexView` の `mathsfFontFamily` / `mathsfFontWeight` で、その `\mathsf` の範囲だけを
 * 小数表示と同じ等幅・700に差し替えている（`.mathsf` だけを狙ったCSS。`.katex` は触らない）。
 * KaTeXが組むのは各グリフを収めたspanの入れ子で、横方向の並びはブラウザの通常のインライン
 * レイアウトなので、mathordのグリフだけ別のフォントにしても記号側の寸法は元のまま保たれる。
 *
 * `\displaystyle` は `\mathsf` の外側に置く。付けないと分数が本文サイズで小さく組まれ、
 * 隣の小数表示より明らかに小さく見える。
 */
const resultLatex = (latex: string) => `\\displaystyle \\mathsf{${latex}}`;

// KaTeXのルート要素は `.katex{font:normal 1.21em ...}` と書かれていて、渡したfontSizeの1.21倍で
// グリフが組まれる。小数表示（styles.resultValue の36px）と数字の大きさをそろえるには、
// LatexViewへ渡す値をこの倍率で割っておく必要がある。
const KATEX_EM_SCALE = 1.21;

// 式の入力欄（トークン列）の文字。**6つのトークン種別で必ず同じ値にすること**——1つでもずれると
// 同じ行の中で数値と単位のベースラインが食い違い、キャレットの高さも合わなくなる。
// 19px では小さいという実機の指摘で21pxへ上げた。行の高さは字送りに合わせて26px。
// **これ以上上げるときは 360×640 でキーパッド下段の `=` がタブバーより上に残るか実測すること**
// （式が2行に折り返したときがいちばん高くなる）。
// キーパッドのセルの内側の余白。**キーの当たり判定（hitSlop）と必ず同じ値にすること。**
// この余白は `keyCell`（外側のView）に付いていて、キー本体（Pressable）は
// `layout.keyHeight` ちょうどの矩形しか持たない。RNの当たり判定は Pressable 自身の矩形なので、
// **この余白はどこにも効かない死に領域になる**——隣り合うキーの間には両側ぶん（6dp）の穴が空き、
// 継ぎ目に指が落ちると何も起きない。さらに最下段では `=` の当たり判定が 42dp（Material の
// 最小 48dp を下回る）になり、狙いが少し下へ逸れるとタブバーの「設定」に当たって画面ごと
// 切り替わっていた（実機で報告された）。hitSlop でセル全体を当たり判定にして塞ぐ。
// Androidでは hitSlop は親の矩形までしか届かないが、セル（keyHeight + 上下の余白）の内側に
// 収まっているので全量が効く。
const EXPRESSION_FONT_SIZE = 21;
const EXPRESSION_LINE_HEIGHT = 26;

// 分数だけは分子・分母を縦に2段積むので、36pxのままだとブロックの高さが小数1行の倍近く（実測80px）になる。
// 22pxまで落とすと数式ブロックの高さが44pxになり、小数1行（44px）とほぼ同じ高さに収まる。
// これ以上小さくすると分母・分子が読みにくくなるので、ここが下限。
const STACKED_RESULT_VALUE_FONT_SIZE = 22;

// 分数の右に置く単位ラベルだけは小数と同じ36pxにしない。2段の分数（数字22px）の横に36pxの
// 単位を並べると、値より単位の方が大きく見えて主従が逆になる（実画面で比較して決めた）。
const STACKED_RESULT_UNIT_FONT_SIZE = 26;

// 上の2つは基準端末（値36px・行44px）での寸法。低い段階では値そのものを小さくするので、
// 分数側も**行の高さに合わせて**下げないと、分数のときだけカードが伸びて数字が切れる
// （分数は分子・分母で行の倍の高さを使う）。単位ラベルは従来の比（26/22）を保つ。
const stackedValueFontSize = (layout: CalculatorLayout) => Math.min(STACKED_RESULT_VALUE_FONT_SIZE, Math.round(layout.resultValueMinHeight / 2));
const stackedUnitFontSize = (layout: CalculatorLayout) => Math.round(stackedValueFontSize(layout) * (STACKED_RESULT_UNIT_FONT_SIZE / STACKED_RESULT_VALUE_FONT_SIZE));

/**
 * 式の入力欄に描くキャレット（カーソル）。
 *
 * OSのキーボードを受けるTextInputは1×1の透明な要素として隠してあり、そもそもキャレットが
 * 見えない。加えてこの電卓は「入力欄を触らずキーパッドで式を組み立てる」設計なので、
 * フォーカスの有無に関わらずカーソル位置が常に見えている必要がある。だからアプリ側で描く。
 *
 * 点滅させるのは、静止した縦棒だと式の一部（`|` のような記号）と見分けられないため。
 * 点滅は reanimated の共有値だけで回し、setState を使わない（1秒ごとに再レンダーが走ると
 * 入力のたびに式の解析までやり直すことになる）。
 */
function ExpressionCaret({ colors }: { colors: ThemeColorPalette }) {
  const opacity = useSharedValue(1);
  useEffect(() => {
    // 消えている時間を短くして「文字の隙間」に見えないようにする。
    opacity.value = withRepeat(withSequence(withTiming(0.15, { duration: 480 }), withTiming(1, { duration: 480 })), -1, false);
  }, [opacity]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      // 幅を持つ要素なので、キャレットの手前と後ろの文字が離れて見えないよう左右のマージンは負にしない。
      // 等幅フォントの字送りより細くしてあるため、文字の並びは崩れない。
      // **高さは EXPRESSION_FONT_SIZE から導く。** 固定値で置くと文字サイズを変えたときに
      // キャレットだけ取り残されて、行の中で高さが合わなくなる（19px時代の 22 がそれだった）。
      style={[{ backgroundColor: colors.primary, borderRadius: 1, height: EXPRESSION_FONT_SIZE + 3, width: 2 }, animatedStyle]}
    />
  );
}

/**
 * 式の入力欄（色分けしたトークン列）の一片。タップされた位置から何文字目かを割り出す。
 *
 * 幅は `onLayout` で実測する。等幅フォントなので「一片の幅に対するタップ位置の割合 × 文字数」が
 * そのまま何文字目かになり、プラットフォームごとに違う等幅の字送り比率を係数として持たずに済む
 * （キャレットの位置を文字幅から計算せず、要素の間に挟み込むのと同じ理由）。
 */
function ExpressionPiece({ accessibilityLabel, children, length, onPlaceCaret, onPress, proportional, start, style }: {
  accessibilityLabel?: string;
  children: ReactNode;
  length: number;
  onPlaceCaret: (position: number) => void;
  onPress?: () => void;
  proportional: boolean;
  start: number;
  style: PressableProps["style"];
}) {
  const widthRef = useRef(0);
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      onLayout={(event) => { widthRef.current = event.nativeEvent.layout.width; }}
      onPress={(event) => {
        const width = widthRef.current;
        // react-native-web はマウスのクリックを DOM の click からそのまま onPress へ渡すので、
        // nativeEvent は MouseEvent そのもので locationX を持たない（ネイティブの
        // GestureResponderEvent だけが持つ）。Webでは同じ意味を持つ offsetX で補う。
        const native = event.nativeEvent as { locationX?: number; offsetX?: number };
        const x = typeof native.locationX === "number" ? native.locationX : native.offsetX;
        // 枠とアイコンを持つ一片（未対応単位）は要素の幅と文字の幅が一致しないので、割合から
        // 文字数を割り出さず末尾へ置く。文字だけの一片は等幅なので割合がそのまま文字数になる。
        const offset = proportional && width > 0 && typeof x === "number" && Number.isFinite(x)
          ? Math.round((Math.max(0, Math.min(width, x)) / width) * length)
          : length;
        onPlaceCaret(start + offset);
        onPress?.();
      }}
      style={style}
    >
      {children}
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
  saveCalculation: "Save calculation", siBase: "SI base", emptyResult: "Enter an expression to see the result. Tap the save button to keep it in your history.", pickUnit: "Choose a registered unit", speedTitle: "Distance, time & speed", speedFormula: "Speed = distance ÷ time     Distance = speed × time", findSpeed: "Find speed", findDistance: "Find distance", findTime: "Find time", savedHistory: "Saved calculations", historyHint: "Latest answers are available as a1, a2, and so on.", clear: "Clear", unitSearch: "Search units, names, or categories", copied: "Calculation copied", copy: "Copy", unitDetails: "Unit details", siConversion: "SI conversion", commonUse: "Common use", close: "Close", advancedMath: "Advanced math", insertUnitTitle: "Search a unit to insert", saveTemplate: "Save", samples: "Examples", keyboardKey: "Keyboard", outputUnit: "Display unit", registered: "Registered", supported: "Supported, not listed", unknown: "Not a usable unit", unknownHint: "Check the symbol or pick a candidate below.", history: "History", use: "Use", noUnit: "SI base", compatible: "Fits this result", allCandidates: "Closest candidates", hintComplete: "Finish", more: "More", showAs: "Show as", fixTap: "Tap the red unit to fix it.", aliasNote: "same as", noSearchResults: "No unit matches this search.", noSearchResultsHint: "Try a different symbol, name, or category.", noHistory: "No saved calculations yet.", noHistoryHint: "Every result you calculate is saved here automatically.", noCompatibleUnits: "No named unit fits this result.", noCompatibleUnitsHint: "The SI form above is the only way to read it.",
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
  historyRestored: "Restored the saved calculation.",
  historyExported: "Exported the calculation history as CSV.",
  csvExportFailed: "Could not export the CSV file.",
  compareUnits: "Compare units",
  compareUnitsHint: "Tap a row to show the result in that unit.",
  baseInput: "Base input",
  decimalForm: "Decimal", significantForm: "Significant figures", significantFormShort: "Sig. fig.", exactForm: "Exact", scientificForm: "Scientific notation",
  significantDigits: (count: number) => `${count} s.f.`,
  sampleConfirmTitle: "Load an example?",
  sampleConfirmMessage: "The expression you have typed will be replaced.",
  sampleConfirmButton: "Load",
  incompleteHint: "Keep typing — the result appears as soon as the expression is complete.",
  quickStartTitle: "Try one",
  quickStartOhmsLaw: "Ohm's law — the answer comes back in V",
  quickStartCurrent: "Ohm's law — the answer comes back in mA",
  quickStartDistance: "Speed × time, shown in km",
  quickStartDefine: "Define a constant — then use it later, like 12V / R",
};
const COPY: Record<AppLanguage, typeof EN_COPY> = {
  en: EN_COPY,
  ja: {
    saveCalculation: "計算を保存", siBase: "SI標準", emptyResult: "式を入力すると結果が出ます。保存ボタンを押すと履歴に残せます。", pickUnit: "登録済み単位から選択", speedTitle: "距離・時間・速度", speedFormula: "速度 ＝ 距離 ÷ 時間　　距離 ＝ 速度 × 時間", findSpeed: "速度を求める", findDistance: "距離を求める", findTime: "時間を求める", savedHistory: "保存済みの計算履歴", historyHint: "最新の結果は a1、a2… として次の式で使えます。", clear: "消去", unitSearch: "単位・読み・カテゴリを検索", copied: "計算結果をコピーしました", copy: "コピー", unitDetails: "単位の説明", siConversion: "SI換算", commonUse: "主な利用分野", close: "閉じる", advancedMath: "上級の数学機能", insertUnitTitle: "単位を検索して入力", saveTemplate: "保存", samples: "サンプル", keyboardKey: "キーボード", outputUnit: "表示単位", registered: "登録済み", supported: "計算対応（候補外）", unknown: "使えない単位", unknownHint: "記号を確認するか、下の候補から選んでください。", history: "履歴", use: "使う", noUnit: "SI標準", compatible: "この結果に合う単位", allCandidates: "近い候補", hintComplete: "確定", more: "他", showAs: "表示単位", fixTap: "赤い単位をタップすると修正できます。", aliasNote: "＝", noSearchResults: "一致する単位が見つかりません。", noSearchResultsHint: "別の記号・名前・カテゴリでも試してください。", noHistory: "保存された計算はまだありません。", noHistoryHint: "計算するたびに自動で保存されます。", noCompatibleUnits: "この結果に合う単位はありません。", noCompatibleUnitsHint: "上のSI表記がこの値の読み方です。",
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
    historyRestored: "保存済みの計算結果を復元しました。",
    historyExported: "計算履歴をCSVとして出力しました。",
    csvExportFailed: "CSVを出力できませんでした。",
    compareUnits: "単位を比較",
    compareUnitsHint: "行をタップするとその単位で表示します。",
    baseInput: "進数入力",
    decimalForm: "小数", significantForm: "有効数字", significantFormShort: "有効数字", exactForm: "分数・π", scientificForm: "科学表記",
    significantDigits: (count: number) => `有効${count}桁`,
    sampleConfirmTitle: "サンプルを読み込みますか？",
    sampleConfirmMessage: "入力中の式は置き換えられます。",
    sampleConfirmButton: "読み込む",
    incompleteHint: "続けて入力すると、式が完成した時点で結果が出ます。",
    quickStartTitle: "試してみる",
    quickStartOhmsLaw: "オームの法則 — 答えは 1 V で返る",
    quickStartCurrent: "オームの法則 — 答えは mA で返る",
    quickStartDistance: "速さ × 時間を km で表示",
    quickStartDefine: "定数を定義 — あとで 12V / R のように使える",
  },
  es: {
    saveCalculation: "Guardar el cálculo", siBase: "Base SI", emptyResult: "Escribe una expresión para ver el resultado. Toca el botón de guardar para conservarlo en el historial.", pickUnit: "Elige una unidad registrada", speedTitle: "Distancia, tiempo y velocidad", speedFormula: "Velocidad = distancia ÷ tiempo     Distancia = velocidad × tiempo", findSpeed: "Calcular velocidad", findDistance: "Calcular distancia", findTime: "Calcular tiempo", savedHistory: "Cálculos guardados", historyHint: "Los últimos resultados están disponibles como a1, a2, etc.", clear: "Borrar", unitSearch: "Buscar unidades, nombres o categorías", copied: "Cálculo copiado", copy: "Copiar", unitDetails: "Detalles de la unidad", siConversion: "Conversión SI", commonUse: "Uso común", close: "Cerrar", advancedMath: "Matemáticas avanzadas", insertUnitTitle: "Buscar una unidad para insertar", saveTemplate: "Guardar", samples: "Ejemplos", keyboardKey: "Teclado", outputUnit: "Unidad mostrada", registered: "Registrada", supported: "Compatible, sin listar", unknown: "Unidad no válida", unknownHint: "Revisa el símbolo o elige un candidato abajo.", history: "Historial", use: "Usar", noUnit: "Base SI", compatible: "Compatible con este resultado", allCandidates: "Candidatos más cercanos", hintComplete: "Completar", more: "Más", showAs: "Mostrar como", fixTap: "Toca la unidad en rojo para corregirla.", aliasNote: "igual a", noSearchResults: "Ninguna unidad coincide con esta búsqueda.", noSearchResultsHint: "Prueba otro símbolo, nombre o categoría.", noHistory: "Aún no hay cálculos guardados.", noHistoryHint: "Cada resultado que calculas se guarda aquí automáticamente.", noCompatibleUnits: "Ninguna unidad con nombre encaja con este resultado.", noCompatibleUnitsHint: "La forma SI de arriba es la única manera de leerlo.",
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
    historyRestored: "Se restauró el cálculo guardado.",
    historyExported: "Historial de cálculos exportado como CSV.",
    csvExportFailed: "No se pudo exportar el archivo CSV.",
    compareUnits: "Comparar unidades",
    compareUnitsHint: "Toca una fila para mostrar el resultado en esa unidad.",
    baseInput: "Introducir en otra base",
    decimalForm: "Decimal", significantForm: "Cifras significativas", significantFormShort: "Cifras sig.", exactForm: "Exacto", scientificForm: "Notación científica",
    significantDigits: (count: number) => `${count} c.s.`,
    sampleConfirmTitle: "¿Cargar un ejemplo?",
    sampleConfirmMessage: "Se reemplazará la expresión que has escrito.",
    sampleConfirmButton: "Cargar",
    incompleteHint: "Sigue escribiendo: el resultado aparece en cuanto la expresión esté completa.",
    quickStartTitle: "Prueba uno",
    quickStartOhmsLaw: "Ley de Ohm: la respuesta sale en V",
    quickStartCurrent: "Ley de Ohm: la respuesta sale en mA",
    quickStartDistance: "Velocidad × tiempo, mostrado en km",
    quickStartDefine: "Define una constante: después la usas como 12V / R",
  },
  "pt-BR": {
    saveCalculation: "Salvar o cálculo", siBase: "Base SI", emptyResult: "Digite uma expressão para ver o resultado. Toque no botão salvar para guardá-lo no histórico.", pickUnit: "Escolha uma unidade registrada", speedTitle: "Distância, tempo e velocidade", speedFormula: "Velocidade = distância ÷ tempo     Distância = velocidade × tempo", findSpeed: "Calcular velocidade", findDistance: "Calcular distância", findTime: "Calcular tempo", savedHistory: "Cálculos salvos", historyHint: "Os últimos resultados ficam disponíveis como a1, a2 etc.", clear: "Limpar", unitSearch: "Buscar unidades, nomes ou categorias", copied: "Cálculo copiado", copy: "Copiar", unitDetails: "Detalhes da unidade", siConversion: "Conversão SI", commonUse: "Uso comum", close: "Fechar", advancedMath: "Matemática avançada", insertUnitTitle: "Buscar uma unidade para inserir", saveTemplate: "Salvar", samples: "Exemplos", keyboardKey: "Teclado", outputUnit: "Unidade de exibição", registered: "Registrada", supported: "Compatível, não listada", unknown: "Unidade inválida", unknownHint: "Verifique o símbolo ou escolha um candidato abaixo.", history: "Histórico", use: "Usar", noUnit: "Base SI", compatible: "Compatível com este resultado", allCandidates: "Candidatos mais próximos", hintComplete: "Concluir", more: "Mais", showAs: "Exibir como", fixTap: "Toque na unidade em vermelho para corrigi-la.", aliasNote: "igual a", noSearchResults: "Nenhuma unidade corresponde a esta busca.", noSearchResultsHint: "Tente outro símbolo, nome ou categoria.", noHistory: "Ainda não há cálculos salvos.", noHistoryHint: "Cada resultado calculado é salvo aqui automaticamente.", noCompatibleUnits: "Nenhuma unidade com nome corresponde a este resultado.", noCompatibleUnitsHint: "A forma SI acima é a única maneira de lê-lo.",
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
    historyRestored: "O cálculo salvo foi restaurado.",
    historyExported: "O histórico de cálculos foi exportado como CSV.",
    csvExportFailed: "Não foi possível exportar o arquivo CSV.",
    compareUnits: "Comparar unidades",
    compareUnitsHint: "Toque em uma linha para exibir o resultado nessa unidade.",
    baseInput: "Inserir em outra base",
    decimalForm: "Decimal", significantForm: "Algarismos significativos", significantFormShort: "Alg. sig.", exactForm: "Exato", scientificForm: "Notação científica",
    significantDigits: (count: number) => `${count} a.s.`,
    sampleConfirmTitle: "Carregar um exemplo?",
    sampleConfirmMessage: "A expressão que você digitou será substituída.",
    sampleConfirmButton: "Carregar",
    incompleteHint: "Continue digitando: o resultado aparece assim que a expressão estiver completa.",
    quickStartTitle: "Experimente",
    quickStartOhmsLaw: "Lei de Ohm: a resposta sai em V",
    quickStartCurrent: "Lei de Ohm: a resposta sai em mA",
    quickStartDistance: "Velocidade × tempo, exibido em km",
    quickStartDefine: "Defina uma constante: depois é só usar como 12V / R",
  },
  de: {
    saveCalculation: "Berechnung speichern", siBase: "SI-Basis", emptyResult: "Gib einen Ausdruck ein, um das Ergebnis zu sehen. Tippe auf die Speichern-Taste, um es im Verlauf zu behalten.", pickUnit: "Registrierte Einheit wählen", speedTitle: "Strecke, Zeit & Geschwindigkeit", speedFormula: "Geschwindigkeit = Strecke ÷ Zeit     Strecke = Geschwindigkeit × Zeit", findSpeed: "Geschwindigkeit berechnen", findDistance: "Strecke berechnen", findTime: "Zeit berechnen", savedHistory: "Gespeicherte Berechnungen", historyHint: "Die letzten Ergebnisse stehen als a1, a2 usw. zur Verfügung.", clear: "Löschen", unitSearch: "Einheiten, Namen oder Kategorien suchen", copied: "Berechnung kopiert", copy: "Kopieren", unitDetails: "Details zur Einheit", siConversion: "SI-Umrechnung", commonUse: "Typische Verwendung", close: "Schließen", advancedMath: "Erweiterte Mathematik", insertUnitTitle: "Einheit suchen und einfügen", saveTemplate: "Speichern", samples: "Beispiele", keyboardKey: "Tastatur", outputUnit: "Anzeigeeinheit", registered: "Registriert", supported: "Unterstützt, nicht gelistet", unknown: "Keine gültige Einheit", unknownHint: "Prüfe das Symbol oder wähle unten einen Vorschlag.", history: "Verlauf", use: "Verwenden", noUnit: "SI-Basis", compatible: "Passt zu diesem Ergebnis", allCandidates: "Nächste Vorschläge", hintComplete: "Fertig", more: "Mehr", showAs: "Anzeigen als", fixTap: "Tippe auf die rote Einheit, um sie zu korrigieren.", aliasNote: "entspricht", noSearchResults: "Keine Einheit passt zu dieser Suche.", noSearchResultsHint: "Versuche ein anderes Symbol, einen anderen Namen oder eine andere Kategorie.", noHistory: "Noch keine gespeicherten Berechnungen.", noHistoryHint: "Jedes berechnete Ergebnis wird hier automatisch gespeichert.", noCompatibleUnits: "Zu diesem Ergebnis passt keine benannte Einheit.", noCompatibleUnitsHint: "Die SI-Schreibweise oben ist die einzige Lesart.",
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
    historyRestored: "Die gespeicherte Berechnung wurde wiederhergestellt.",
    historyExported: "Der Berechnungsverlauf wurde als CSV exportiert.",
    csvExportFailed: "Die CSV-Datei konnte nicht exportiert werden.",
    compareUnits: "Einheiten vergleichen",
    compareUnitsHint: "Tippe auf eine Zeile, um das Ergebnis in dieser Einheit anzuzeigen.",
    baseInput: "Eingabe im Zahlensystem",
    decimalForm: "Dezimal", significantForm: "Signifikante Stellen", significantFormShort: "Sig. Stellen", exactForm: "Exakt", scientificForm: "Wissenschaftliche Notation",
    significantDigits: (count: number) => `${count} gelt. Ziffern`,
    sampleConfirmTitle: "Beispiel laden?",
    sampleConfirmMessage: "Der eingegebene Ausdruck wird ersetzt.",
    sampleConfirmButton: "Laden",
    incompleteHint: "Tippe weiter – das Ergebnis erscheint, sobald der Ausdruck vollständig ist.",
    quickStartTitle: "Probier eins",
    quickStartOhmsLaw: "Ohmsches Gesetz – die Antwort kommt in V",
    quickStartCurrent: "Ohmsches Gesetz – die Antwort kommt in mA",
    quickStartDistance: "Geschwindigkeit × Zeit, angezeigt in km",
    quickStartDefine: "Konstante definieren – danach als 12V / R nutzen",
  },
  fr: {
    saveCalculation: "Enregistrer le calcul", siBase: "Base SI", emptyResult: "Saisissez une expression pour voir le résultat. Appuyez sur le bouton d'enregistrement pour le garder dans l'historique.", pickUnit: "Choisir une unité enregistrée", speedTitle: "Distance, temps et vitesse", speedFormula: "Vitesse = distance ÷ temps     Distance = vitesse × temps", findSpeed: "Calculer la vitesse", findDistance: "Calculer la distance", findTime: "Calculer le temps", savedHistory: "Calculs enregistrés", historyHint: "Les derniers résultats sont disponibles sous la forme a1, a2, etc.", clear: "Effacer", unitSearch: "Rechercher des unités, des noms ou des catégories", copied: "Calcul copié", copy: "Copier", unitDetails: "Détails de l'unité", siConversion: "Conversion SI", commonUse: "Usage courant", close: "Fermer", advancedMath: "Mathématiques avancées", insertUnitTitle: "Rechercher une unité à insérer", saveTemplate: "Enregistrer", samples: "Exemples", keyboardKey: "Clavier", outputUnit: "Unité affichée", registered: "Enregistrée", supported: "Prise en charge, non listée", unknown: "Unité non valide", unknownHint: "Vérifiez le symbole ou choisissez un candidat ci-dessous.", history: "Historique", use: "Utiliser", noUnit: "Base SI", compatible: "Compatible avec ce résultat", allCandidates: "Candidats les plus proches", hintComplete: "Terminer", more: "Plus", showAs: "Afficher en", fixTap: "Touchez l'unité en rouge pour la corriger.", aliasNote: "identique à", noSearchResults: "Aucune unité ne correspond à cette recherche.", noSearchResultsHint: "Essayez un autre symbole, nom ou catégorie.", noHistory: "Aucun calcul enregistré pour le moment.", noHistoryHint: "Chaque résultat calculé est enregistré ici automatiquement.", noCompatibleUnits: "Aucune unité nommée ne correspond à ce résultat.", noCompatibleUnitsHint: "L'écriture SI ci-dessus est la seule lecture possible.",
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
    historyRestored: "Le calcul enregistré a été restauré.",
    historyExported: "L'historique des calculs a été exporté au format CSV.",
    csvExportFailed: "Impossible d'exporter le fichier CSV.",
    compareUnits: "Comparer les unités",
    compareUnitsHint: "Touchez une ligne pour afficher le résultat dans cette unité.",
    baseInput: "Saisie dans une base",
    decimalForm: "Décimal", significantForm: "Chiffres significatifs", significantFormShort: "Chiffres sig.", exactForm: "Exact", scientificForm: "Notation scientifique",
    significantDigits: (count: number) => `${count} c.s.`,
    sampleConfirmTitle: "Charger un exemple ?",
    sampleConfirmMessage: "L'expression que vous avez saisie sera remplacée.",
    sampleConfirmButton: "Charger",
    incompleteHint: "Continuez à saisir : le résultat apparaît dès que l'expression est complète.",
    quickStartTitle: "Essayez",
    quickStartOhmsLaw: "Loi d'Ohm : la réponse s'affiche en V",
    quickStartCurrent: "Loi d'Ohm : la réponse s'affiche en mA",
    quickStartDistance: "Vitesse × temps, affiché en km",
    quickStartDefine: "Définissez une constante : ensuite utilisez-la comme 12V / R",
  },
};

// オンボーディングの3スライド。EN_COPYと同様に英語を正としたRecordで持ち、言語追加時のキー漏れを型エラーで検出する。
type OnboardingSlide = { title: string; body: string; example: string };
const ONBOARDING_SLIDES: Record<AppLanguage, OnboardingSlide[]> = {
  en: [
    { title: "Calculate with units, directly", body: "Type an expression with units, such as 1kΩ × 1mA. The app normalizes it to SI before calculating.", example: "1kΩ × 1mA" },
    { title: "Mistakes are caught, not calculated", body: "3m + 2kg is refused with the reason: length and mass cannot be added. Mistyped units turn red — tap one to fix it.", example: "3m + 2kg" },
    { title: "Answers in the unit you mean", body: "1kΩ × 1mA comes back as 1 V, and 12V / 4.7kΩ as 2.55 mA. Tap a chip under the result to switch units. Step-by-step formulas live in the Library tab.", example: "12V / 4.7kΩ" },
  ],
  ja: [
    { title: "単位のまま計算できます", body: "1kΩ × 1mA のように単位を含む式を入力するだけです。計算前にSI標準へ正規化されます。", example: "1kΩ × 1mA" },
    { title: "間違いは計算せず、理由を教えます", body: "3m + 2kg は「長さと質量は足し引きできません」と止まります。入力ミスの単位は赤くなり、タップで直せます。", example: "3m + 2kg" },
    { title: "答えは読みたい単位で", body: "1kΩ × 1mA は 1 V、12V / 4.7kΩ は 2.55 mA で返ります。結果の下のチップで単位を切り替えられます。手順のある公式は「ライブラリ」タブにあります。", example: "12V / 4.7kΩ" },
  ],
  es: [
    { title: "Calcula directamente con unidades", body: "Escribe una expresión con unidades, como 1kΩ × 1mA. La app la normaliza a SI antes de calcular.", example: "1kΩ × 1mA" },
    { title: "Los errores se detectan, no se calculan", body: "3m + 2kg se rechaza con el motivo: longitud y masa no se pueden sumar. Las unidades mal escritas aparecen en rojo; tócalas para corregirlas.", example: "3m + 2kg" },
    { title: "Respuestas en la unidad que quieres", body: "1kΩ × 1mA devuelve 1 V, y 12V / 4.7kΩ devuelve 2.55 mA. Toca un chip bajo el resultado para cambiar de unidad. Las fórmulas paso a paso están en la pestaña Biblioteca.", example: "12V / 4.7kΩ" },
  ],
  "pt-BR": [
    { title: "Calcule diretamente com unidades", body: "Digite uma expressão com unidades, como 1kΩ × 1mA. O app a normaliza para SI antes de calcular.", example: "1kΩ × 1mA" },
    { title: "Erros são detectados, não calculados", body: "3m + 2kg é recusado com o motivo: comprimento e massa não podem ser somados. Unidades digitadas errado ficam vermelhas; toque para corrigir.", example: "3m + 2kg" },
    { title: "Respostas na unidade que você quer", body: "1kΩ × 1mA retorna 1 V, e 12V / 4.7kΩ retorna 2.55 mA. Toque em um chip abaixo do resultado para trocar a unidade. As fórmulas passo a passo ficam na aba Biblioteca.", example: "12V / 4.7kΩ" },
  ],
  de: [
    { title: "Direkt mit Einheiten rechnen", body: "Gib einen Ausdruck mit Einheiten ein, zum Beispiel 1kΩ × 1mA. Die App normalisiert ihn vor der Berechnung auf SI.", example: "1kΩ × 1mA" },
    { title: "Fehler werden erkannt, nicht gerechnet", body: "3m + 2kg wird mit Begründung abgelehnt: Länge und Masse lassen sich nicht addieren. Falsch geschriebene Einheiten werden rot – tippe darauf, um sie zu korrigieren.", example: "3m + 2kg" },
    { title: "Antworten in der Einheit, die du meinst", body: "1kΩ × 1mA ergibt 1 V, 12V / 4.7kΩ ergibt 2.55 mA. Tippe auf einen Chip unter dem Ergebnis, um die Einheit zu wechseln. Schrittweise Formeln findest du im Tab Bibliothek.", example: "12V / 4.7kΩ" },
  ],
  fr: [
    { title: "Calculez directement avec des unités", body: "Saisissez une expression avec des unités, comme 1kΩ × 1mA. L'application la normalise en SI avant de calculer.", example: "1kΩ × 1mA" },
    { title: "Les erreurs sont détectées, pas calculées", body: "3m + 2kg est refusé avec la raison : une longueur et une masse ne s'additionnent pas. Les unités mal saisies passent en rouge ; touchez-les pour les corriger.", example: "3m + 2kg" },
    { title: "Des réponses dans l'unité voulue", body: "1kΩ × 1mA donne 1 V et 12V / 4.7kΩ donne 2.55 mA. Touchez une puce sous le résultat pour changer d'unité. Les formules pas à pas sont dans l'onglet Bibliothèque.", example: "12V / 4.7kΩ" },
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
  const layout = useMemo(
    () => resolveCalculatorLayout({ bannerHeight: isBannerVisible ? CALCULATOR_BANNER_HEIGHT : 0, fontScale, height: windowHeight }),
    [fontScale, isBannerVisible, windowHeight],
  );
  const styles = useMemo(() => createStyles(colors, layout), [colors, layout]);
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
  const { constants, history, favoriteUnits, upsertConstant, removeConstant, addHistoryEntry, clearHistory, isLoading: isHistoryLoading } = useCalculatorStore();
  const { isPro } = usePro();
  const { completeOnboarding, hasSeenOnboarding, isReady, language, locale, measuringStandard, resultDigits, t, unitGroupLabel, unitSystem } = useGlobalSettings();
  const [onboardingStep, setOnboardingStep] = useState(0);
  // 起動時の初期式は「固定のサンプル」ではなく「最後に計算した式」にしてほしいという要望に対応する
  // ため、ここでは空欄で始め、履歴の読み込みが終わった時点で下のuseEffectがhistory[0]を反映する
  // （履歴が無ければ空欄のまま。入力例はexpressionPlaceholderで見せているので初見でも迷わない）。
  const [expression, setExpression] = useState("");
  // キャレット（テキスト選択範囲）を追跡し、単位チップ・キーパッドの入力先を「末尾」ではなく
  // 「今カーソルがある位置」にするために使う。pendingSelection はプログラムから挿入した直後だけ
  // TextInput の selection props を強制するための一時的な値で、適用後すぐ null に戻して
  // ユーザー自身のカーソル操作と競合しないようにする。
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
  const [showHistory, setShowHistory] = useState(false);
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
  // 単位比較表はデフォルト折りたたみ。永続化はしない（開閉状態は画面を開くたびリセットしてよい）。
  const [showComparison, setShowComparison] = useState(false);
  // 結果カードの大きい数値をどの基数で描くか（表示モード）。showComparisonと同様、永続化しない。
  const [activeBase, setActiveBase] = useState<NumberBase>(10);
  // 小数 ⇔ 厳密値（分数・π・√）の切り替え。厳密な形を出せない値のときは exactValue が null に
  // なり、この state に関係なく小数を出す。state 自体は残しておく（同じ種類の計算を続けるとき、
  // 途中で値が整数になっただけで設定が戻ってしまうのを避けるため。activeBase と同じ扱い）。
  const [valueForm, setValueForm] = useState<ValueForm>("decimal");
  // 式が空のときだけ有効になる、進数の桁を直接打ち込むモード。nullなら通常の電卓。
  // showComparisonと同様、永続化しない（画面を開くたびリセットしてよい）。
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
  const unitSearchRef = useRef<TextInput>(null);
  // 式のOSキーボード受け口（画面には出ない1×1のTextInput）。表示欄をタップしたときに
  // フォーカスを移すためだけに持つ。
  const expressionInputRef = useRef<TextInput>(null);
  /**
   * 結果カードの下半分（単位チップ・比較表・SI行・履歴・サンプル）のスクロール。
   * **式が変わったら必ず先頭へ戻す。** Androidの ScrollView は内容が縮んでも contentOffset を
   * クランプしないので、比較表を開いて下まで見たあとに式を打ち直すと、チップ列が画面の外に
   * 残ったままになる（単位レールの railScrollKey・サンプル一覧の key と同じ事象）。
   */
  const resultScrollRef = useRef<ScrollView>(null);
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
  // 履歴の表示件数はProでも無料でも同じにしている（以前は無料5件で打ち切っていた）。
  // 打ち切りは a1・a2… の自動定数と食い違うのが致命的で、autoConstantsは常に全履歴から作るため、
  // 無料ユーザーは見えない a12 を式から参照できてしまっていた。加えて「計算のたびに履歴が消える」は
  // 電卓アプリの低評価の定番パターン（docs/market-research-2026-09.md 第4節）で、
  // 無料の価値を削ってProを売る設計はこのジャンルで最も反発が強い。
  const visibleHistory = history;
  // 「定数」パネルに π・e の後ろへ並べる名前＝**自分で定義した定数だけ**。
  // 履歴参照（a1・a2…）も一度は並べたが、数件だけ出しても中途半端で（全部出すとボタンが
  // 数十個に膨らむ）、履歴は入力欄の下の履歴バーから開く方が早い。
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
  const autoConstants = useMemo(() => historyToAutoConstants(history), [history]);
  const availableConstants = useMemo(() => [...constants, ...autoConstants], [autoConstants, constants]);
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

  const identifiers = useMemo(
    () => [...constants.map((item) => item.symbol), ...autoConstants.map((item) => item.symbol)],
    [autoConstants, constants],
  );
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
  const targetUnitRegistration = useMemo(() => getUnitRegistration(displayUnit), [displayUnit]);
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
  const unitRail = useUnitRail({
    analysis,
    enabled: baseInputMode === null,
    expression,
    fixSelection,
    identifiers,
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
  const siChipActive = !displayUnit || Boolean(display?.isFallback);

  const comparisonRows = useMemo(() => {
    // measuringStandardが変わるとcup/tbsp/tspの換算値が変わるため、依存配列に含めて表を再計算させる（値自体は使わない）。
    void measuringStandard;
    return buildUnitComparisonRows(result ?? undefined, {
      unitSystem,
      hints: [displayUnit, expression, display?.si],
      activeUnit: displayUnit,
      locale,
      maxDigits: resultDigits,
    });
  }, [display, displayUnit, expression, locale, measuringStandard, result, resultDigits, unitSystem]);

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
  const showBaseChips = canRepresentInBase(result ?? undefined) && !displayUnit;
  // 大きい数値の基数表示も上と同じ条件（無次元の安全整数・表示単位が空）でだけ行う。この条件を
  // 外すと、進数表示に切り替えた後に単位付きの式へ書き換えたときactiveBaseが10のまま残らず、
  // 単位付きの値を誤って基数表記してしまう。
  const resultBaseParts = useMemo(
    () => (result && activeBase !== 10 && canRepresentInBase(result) && !displayUnit ? formatInBaseParts(result.siValue, activeBase) : null),
    [activeBase, displayUnit, result],
  );

  // 小数で出た結果を分数・πの倍数・√の倍数として言い当てられるか（lib/exact-value.ts）。
  // 進数表示（resultBaseParts）とは排他になる。厳密な形が出るのは整数でない値だけで、進数表示は
  // 安全整数のときだけ出すため、両方が同時に有効になることはない。
  // 有限小数（0.051 → 51/1000）は言い換えになっていないので、チップごと出さない。
  // **ただし自分で割り算を打ったときは出す。** `1/5` と打った人にとって `0.2` しか出ないのは
  // 「分数が消えた」としか見えない（実機で報告された）。割り算を打つ＝分数の形を求めている、と
  // 読めるので、そこだけ有限小数の抑制から外す。`5cm + 1mm` → 0.051 のように自分で割っていない
  // 式は従来どおり抑制したまま（51/1000 は言い換えになっていない）。
  // 単位の中の `/`（`0.25m/s`）は割り算ではないので数えない（hasDivisionOperator）。
  const exactValue = useMemo(() => {
    if (!display || baseInputMode !== null) return null;
    const found = findExactValue(display.numeric);
    if (!found) return null;
    return !isTerminatingDecimalFraction(found) || hasDivisionOperator(analysis.segments) ? found : null;
  }, [analysis.segments, baseInputMode, display]);

  // 分数（\frac）は縦に2段積むので、小数と同じ文字サイズで組むと高さが倍以上になり、
  // 小数から切り替えた瞬間に結果カードだけ別物のように見える。段数に応じて文字サイズを
  // 落とし、ブロック全体の高さが小数1行（resultValueの36px・行の高さ44px）に近くなるよう揃える。
  // 分数を含まない形（√3・2π など）は1段なので小数と同じ大きさのままでよい。
  const isStackedExactValue = Boolean(exactValue?.latex.includes("\\frac"));
  const exactFontSize = isStackedExactValue ? stackedValueFontSize(layout) : layout.resultValueFontSize;

  // 入力式から読める有効数字の桁数（lib/significant-figures.ts）。加減算が混ざる式や
  // リテラルが無い式ではnullになり、そのときは丸めずに科学表記だけを出す。
  const inferredSignificantDigits = useMemo(() => inferSignificantDigits(expression), [expression]);

  // 結果を「a × 10ⁿ」で読む表示モード。**役に立つときだけチップを出す**ため、ここでnullを
  // 返した場合はチップも並べない。役に立つのは (1) 有効数字で丸めて桁が落ちたとき、
  // (2) 桁が大きい・小さいとき（10³以上か10⁻³未満）。5.1 のような値に小数と同じ表記の
  // 選択肢を並べても読み替えになっていない（指数0では倍率の因子を書かないので、
  // 丸めが起きていなければ小数と一字一句同じものが出る）。
  // 表示単位へ換算したあとにまだ主張してよい桁数。オフセットを持つ単位（°C・°F）への換算を
  // 挟むと桁では追えなくなるので null に落ちる（significantDigitsAfterConversion）。
  // SI表記へフォールバックしているときは換算が挟まらないので空文字を渡す。
  const displaySignificantDigits = useMemo(
    () => (display ? significantDigitsAfterConversion(inferredSignificantDigits, display.isFallback ? "" : displayUnit) : null),
    [display, displayUnit, inferredSignificantDigits],
  );

  // 有効数字で丸めた小数（`0.90`）。10のべきへは直さないので、小数表示から切り替えても
  // 桁の位置がそのまま読める。何も変わらない（丸めても同じ文字列）ときは null が返る。
  const significantValue = useMemo(
    () => (display && baseInputMode === null ? toSignificantDecimal(display.numeric, { significantDigits: displaySignificantDigits, locale }) : null),
    [baseInputMode, display, displaySignificantDigits, locale],
  );

  const scientificValue = useMemo(() => {
    if (!display || baseInputMode !== null) return null;
    const notation = toScientificNotation(display.numeric, { significantDigits: displaySignificantDigits, locale });
    if (!notation) return null;
    // **指数が0なら出さない。** そのとき科学表記は倍率の因子を書かないので、有効数字の
    // チップ（上）や小数と一字一句同じものになり、押しても何も変わらないチップが並ぶ。
    return notation.exponent === 0 ? null : notation;
  }, [baseInputMode, display, displaySignificantDigits, locale]);

  // 並べるチップ。小数は常に、それ以外はその形で出せるときだけ。stateが出せない形を
  // 指していても表示側で小数へ戻る（exactValueと同じ扱い）ので、stateは消しに行かない。
  const availableValueForms = useMemo(
    () => VALUE_FORMS.filter((form) => form === "decimal"
      || (form === "significant" ? Boolean(significantValue) : form === "exact" ? Boolean(exactValue) : Boolean(scientificValue))),
    [exactValue, scientificValue, significantValue],
  );

  // コピーには画面に出ているものと同じ表記を渡す。厳密値に切り替えているのに小数がコピーされると、
  // 画面と手元のメモが食い違う。
  // 丸めた形（有効数字・科学表記）は text / significantDigits / roundedFrom の3つを同じ意味で
  // 持つので、描画をひとまとめにする。厳密値（分数・√）だけはKaTeXが要るので別。
  const roundedValue: { text: string; significantDigits: number | null; roundedFrom: string | null } | null =
    valueForm === "scientific" ? scientificValue : valueForm === "significant" ? significantValue : null;

  // 表示桁の上限（設定タブの resultDigits）で実際に値が切り詰められたときだけ、切り詰めて
  // いない値を小さく併記する。**4桁にしていると `2.553 mA` がちょうどの値と見分けられない**
  // （利用者からの指摘）。有効数字の丸め（roundedValue.roundedFrom）が既に同じ形で元の値を
  // 出しているので、見せ方をそろえる。
  //
  // 小数表示のときだけ出す。有効数字・科学表記は自前の `roundedFrom` を持っていて、そちらは
  // resultDigits を通さないので切り詰めが起きない。進数表示は整数なので同じく起きない。
  const displayDigitsNote = useMemo(
    () => (display && baseInputMode === null ? displayDigitsRoundedFrom(display.numeric, locale, resultDigits) : null),
    [baseInputMode, display, locale, resultDigits],
  );

  // 時間の結果を `27 h 46 m 40 s` のように分けた併記（lib/time-breakdown.ts）。丸める前の値を秒まで分ける
  // （併記は丸める前の値の行の下に出るので、その行を分けたものとして読まれる）。科学表記・厳密値は
  // 読み方そのものを変えるモードなので出さない。SI表記へフォールバックしているとき（秒）は分ける先が無い。
  const timeBreakdown = useMemo(() => {
    if (!display || baseInputMode !== null || display.isFallback || activeBase !== 10) return null;
    if (valueForm === "scientific" && scientificValue) return null;
    if (valueForm === "exact" && exactValue) return null;
    return formatTimeBreakdown({ value: display.numeric, unit: displayUnit });
  }, [activeBase, baseInputMode, display, displayUnit, exactValue, scientificValue, valueForm]);

  const shownValueText = !display
    ? ""
    : valueForm === "exact" && exactValue
      ? `${exactValue.text}${display.unitLabel ? ` ${display.unitLabel}` : ""}`
      : valueForm === "scientific" && scientificValue
        ? `${scientificValue.text}${display.unitLabel ? ` ${display.unitLabel}` : ""}`
        : valueForm === "significant" && significantValue
          ? `${significantValue.text}${display.unitLabel ? ` ${display.unitLabel}` : ""}`
          : display.value;

  /**
   * **結果カードがいま何を出しているか。** カードは「主表示までの固定部」と「単位チップから下の
   * スクロール部」に割れているので、**同じ条件を2箇所で書き分けると必ずずれる**（数字は出ているのに
   * 下が空状態のもの、という形になる）。判定はここ1つに閉じる。
   */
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
  // カードの下半分（スクロール部）に中身があるか。診断・書きかけ・進数入力中は無いので、
  // 固定部だけで1枚のカードとして角丸を閉じる。
  const hasResultBody = resultMode === "value" || resultMode === "empty";

  // 式が変わったらカード下半分のスクロールを先頭へ戻す（上の resultScrollRef の注記）。
  // 表示単位を変えただけ（比較表の行をタップ）では戻さない——そのときは利用者が
  // 自分でその位置を見ているので、勝手に巻き戻すと選び直しができない。
  useEffect(() => {
    resultScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [expression]);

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

  const calculate = async (expressionOverride?: string, targetUnitOverride?: string) => {
    const input = (expressionOverride ?? expression).trim();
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
      setKeyboardTool("units");
      playErrorShake();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    setError("");
    setNotice("");
    try {
      // リアルタイム表示と同じ評価関数を使う（定数定義の扱いが2箇所でずれないようにするため）。
      // 保存は副作用なので、確定操作であるここだけで行う。
      const { quantity, definition } = evaluateCalculatorInput(input, availableConstants);
      if (definition) {
        await upsertConstant(definition.symbol, definition.expression);
        setNotice(copy.constantSaved(definition.symbol));
      }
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
        await addHistoryEntry({
          id: `${Date.now()}-${input}`,
          expression: input,
          resultText: output,
          quantity,
          targetUnit: usedTargetUnit,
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
    }
  };

  /** プログラムから式を書き換えた直後にキャレットを挿入位置の直後へ移すための共通処理。
   * pendingSelection は次のレンダー後に自動で解除され、以降はユーザー自身のカーソル操作を邪魔しない。
   *
   * **ここで接頭語の記録（prefixEntry）を必ず捨てる。** キャレットが動く＝押した直後ではなくなる
   * ので、記録を残すと「離して戻る」だけでトグルが復活し、利用者がもう接頭語のつもりでいない
   * 1文字を消したり差し替えたりする（`⌫` で式を編集してから戻った場合も同じ）。接頭語キー自身と
   * 補完の確定は**この呼び出しの後で**改めて `setPrefixEntry` するので、意図した記録だけが残る。 */
  const placeCaret = (position: number) => {
    const next = { start: position, end: position };
    setSelection(next);
    setPendingSelection(next);
    setPrefixEntry(null);
  };

  /** 式の表示欄をタップしたときの共通処理。キャレットを動かすだけで、**OSのキーボードは出さない**。
   *
   * 出すと画面の下半分を覆ってキーパッドが隠れるので、式を組み立てるたびに閉じる操作が要る
   * （Androidで実際にそうなっていた）。この電卓は数字・演算子・単位・接頭語をすべて画面の
   * キーで打てるので、OSのキーボードが要るのは定数名・単位名を打つときだけ。出すかどうかは
   * 編集キー行のキーボードキーで利用者が決める。
   *
   * **Webだけは従来どおりフォーカスを移す。** あちらに軟キーボードは無く、フォーカスが無いと
   * 物理キーボードからの入力を受け取れない（式を打てなくなる）。 */
  const placeCaretFromTap = (position: number) => {
    markUserInteraction();
    if (Platform.OS === "web") expressionInputRef.current?.focus();
    placeCaret(Math.max(0, Math.min(expression.length, position)));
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

  // 確定は = キーだけでなく、入力欄の右の結果ボタンとキーボードの改行（onSubmitEditing）からも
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
    // （実機で指摘された）。キーパッド本体に `=` は無く、確定は入力欄の右のボタンと
    // OSキーボードの改行（submitCalculation）が担う。
    if (key === "=" && !literal) {
      submitCalculation();
      return;
    }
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

  const applyTargetUnit = (unit: string) => {
    setTargetUnit(unit);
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

  // シートのチップの点灯は「今の表示単位」を示すものなので、式へ挿す用途のときは何も点けない。
  const pickerChipActive = (symbol: string) => unitPickerMode === "display" && displayUnit === symbol;

  const chooseUnit = (unit: string) => {
    if (unitPickerMode === "insert") applyUnitCandidate(unit);
    else applyTargetUnit(unit);
    setUnitSearch("");
    setShowUnitPicker(false);
  };

  const restoreHistory = (entry: (typeof history)[number]) => {
    markUserInteraction();
    // 進数入力モードのまま通常の式を読み込むと、桁の制限が効いたまま計算もできない
    // 宙ぶらりんの状態になる。式を丸ごと差し替える経路では必ずモードを解除する。
    setBaseInputMode(null);
    resetPalette();
    setExpression(entry.expression);
    placeCaret(entry.expression.length);
    setTargetUnit(entry.targetUnit);
    setFixSelection(null);
    setError("");
    setNotice(copy.historyRestored);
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

  // pendingSelection は挿入直後の1回だけ TextInput のカーソル位置を強制するためのもの。
  // 反映済みの次のレンダーで解除し、以降はユーザー自身の操作でカーソルを自由に動かせるようにする。
  useEffect(() => {
    if (!pendingSelection) return;
    const timer = setTimeout(() => setPendingSelection(null), 0);
    return () => clearTimeout(timer);
  }, [pendingSelection]);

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
    setBaseInputMode(null);
    resetPalette();
    setExpression(restored.expression);
    placeCaret(restored.expression.length);
    setTargetUnit(restored.targetUnit);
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
      setBaseInputMode(null);
      resetPalette();
      setExpression(shortcut.expression);
      placeCaret(shortcut.expression.length);
      setTargetUnit(shortcut.targetUnit);
      setFixSelection(null);
      setError("");
      setNotice(action === "speed" ? copy.speedExampleReady : copy.pressureExampleReady);
    }
    if (shortcut.sampleCategory) {
      setSampleCategory(shortcut.sampleCategory);
      setNotice(copy.chooseSampleToStart);
    }
  }, [copy, language, quick, resetPalette]);

  useEffect(() => {
    const nextExpression = Array.isArray(presetExpression) ? presetExpression[0] : presetExpression;
    const nextUnit = Array.isArray(presetUnit) ? presetUnit[0] : presetUnit;
    if (!nextExpression) return;
    // 式と表示単位をまとめて1つのトークンにして比較する（式が同じで単位だけ違う遷移も拾う）。
    const presetToken = `${nextExpression}\u0000${nextUnit ?? ""}`;
    if (appliedPresetRef.current === presetToken) return;
    appliedPresetRef.current = presetToken;
    setBaseInputMode(null);
    resetPalette();
    setExpression(nextExpression);
    placeCaret(nextExpression.length);
    setTargetUnit(nextUnit ?? "");
    setFixSelection(null);
    setError("");
    setNotice(copy.savedItemLoaded);
  }, [copy, language, presetExpression, presetUnit, resetPalette]);

  const applySample = (sample: SampleCalculation) => {
    markUserInteraction();
    // restoreHistoryと同じ理由で、通常の式を読み込む前に進数入力モードを解除する。
    setBaseInputMode(null);
    resetPalette();
    const sampleTargetUnit = targetUnitForSample(sample);
    setExpression(sample.expression);
    placeCaret(sample.expression.length);
    setTargetUnit(sampleTargetUnit);
    setFixSelection(null);
    setError("");
    setNotice("");
    void calculate(sample.expression, sampleTargetUnit);
  };

  // 空状態のクイックスタート。サンプル（applySample）と違って表示単位を決めず、= も押さない。
  // リアルタイム計算がそのまま結果を出し、表示単位の自動選択が 5.1 cm / 2.55 mA / 90 km を選ぶ。
  const applyQuickStart = (nextExpression: string) => {
    markUserInteraction();
    setBaseInputMode(null);
    resetPalette();
    setExpression(nextExpression);
    placeCaret(nextExpression.length);
    setFixSelection(null);
    setError("");
    setNotice("");
  };

  // サンプルを「選んだ」瞬間に確認する。閲覧（シートを開いて眺める）は自由にできるべきなので、
  // 確認するのはタップされた時点だけにする。入力が空なら壊すものが無いので即適用でよい。
  const selectSample = (sample: SampleCalculation) => {
    // 既に同じ式が入っているサンプル（一覧で光っている方）は置き換えても失うものが無いので確認しない。
    if (!expression.trim() || sample.id === activeSampleId) {
      applySample(sample);
      setShowSamples(false);
      return;
    }
    // モーダルの中にConfirmDialogを重ねず、シートを閉じてから確認ダイアログを出す。
    setShowSamples(false);
    setPendingSample(sample);
  };

  const exportHistory = async () => {
    if (!isPro) {
      router.push("/pro");
      return;
    }
    try {
      await exportCalculationHistory(history, language);
      setNotice(copy.historyExported);
    } catch (cause) {
      // エンジンのエラー(UnitError)は現在の言語で表示する。UnitError以外は従来どおり
      // Error.message をそのまま出す（バックアップ処理など別系統のエラーもここを通るため）。
      setError(cause instanceof Error ? (unitErrorMessage(cause, language) ?? cause.message) : copy.csvExportFailed);
    }
  };

  const copyCalculation = async () => {
    if (!display) return;
    try {
      await Clipboard.setStringAsync(`${expression} = ${shownValueText}\n${copy.siBase}: ${display.si}`);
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

  /** 単位レールを出すか。縦に余裕のある端末では、どのツールを開いていても出しておく。
   * 低い端末ではレールの1行（約40px）が結果カードの表示域を圧迫するので、「単位」を開いている
   * 間だけにする。OSのキーボードで打っている間は `5mpa` の修正候補が要るので高さを問わず出す。
   *
   * **Webではフォーカスを条件に入れない。** あちらは式をタップするだけで隠しTextInputへ
   * フォーカスが移るので、低い端末で式に触るたびに行が出入りしてしまう。
   *
   * 進数入力中は行ごと出さない。FFのような生の桁を式として解析するので「使えない単位」の
   * 赤い警告や見当違いの候補が並ぶ。 */
  const showUnitRail = baseInputMode === null
    && (layout.unitRailAlwaysVisible || keyboardTool === "units" || (Platform.OS !== "web" && isKeyboardInputActive));

  // 結果カードの基数チップ列（表示専用）。押しても入力欄は変わらず、大きい数値の読み方だけが変わる。
  // ハイライトは常に「いま表示している基数」を指す。入力中の基数は別のバーが持つので、
  // ここに baseInputMode を混ぜないこと（10進の値を出しながらHEXが光る、という食い違いになる）。
  const baseChipsRow = showBaseChips ? (
    <View style={styles.baseChipRow}>
      {NUMBER_BASES.map((base) => (
        <Pressable
          accessibilityLabel={BASE_META[base].label}
          key={base}
          onPress={() => { markUserInteraction(); setValueForm("decimal"); setActiveBase(base); }}
          style={({ pressed }) => [styles.baseChip, activeBase === base && styles.baseChipActive, pressed && styles.pressed]}
        >
          <Text style={[styles.baseChipText, activeBase === base && styles.baseChipTextActive]}>{BASE_META[base].label}</Text>
        </Pressable>
      ))}
    </View>
  ) : null;

  // **表示モードと基数は排他。** 無次元の安全整数で桁が大きい値（例 `2000*3`）は
  // 基数チップと科学表記チップの両方が出るので、片方を選んだらもう片方を既定へ戻す。
  // 戻さないと、HEXを選んだあと科学表記に切り替えたときに**HEXが光ったまま科学表記の値が出て**、
  // その状態で別の基数を押しても画面が変わらない（進数チップと入力バーを分けたときと同じ食い違い）。
  // 小数 ⇔ 厳密値 ⇔ 科学表記の切り替え列。出せる形が2つ以上あるときだけ出す（常に出すと、
  // 押しても何も変わらないボタンが並ぶことになる）。進数チップと同じ位置に置くが、色は
  // 単位まわりと同じprimary系にして「値そのものの読み替え」と「桁の読み替え」を見分けられる
  // ようにしている。
  const valueFormLabel = (form: ValueForm) => (form === "decimal" ? copy.decimalForm : form === "significant" ? copy.significantForm : form === "exact" ? copy.exactForm : copy.scientificForm);
  const valueFormRow = availableValueForms.length > 1 ? (
    <View style={styles.baseChipRow}>
      {availableValueForms.map((form) => (
        <Pressable
          accessibilityLabel={valueFormLabel(form)}
          key={form}
          onPress={() => { markUserInteraction(); setActiveBase(10); setValueForm(form); }}
          style={({ pressed }) => [styles.valueFormChip, valueForm === form && styles.valueFormChipActive, pressed && styles.pressed]}
        >
          <Text style={[styles.valueFormChipText, valueForm === form && styles.valueFormChipTextActive]}>
            {form === "scientific" ? SCIENTIFIC_FORM_LABEL : form === "significant" ? copy.significantFormShort : valueFormLabel(form)}
          </Text>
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
  const pressKeyRef = useRef(pressKey);
  useEffect(() => {
    pressKeyRef.current = pressKey;
  });
  const stablePressKey = useCallback((key: string) => pressKeyRef.current(key), []);
  const stableInsertText = useCallback((text: string) => pressKeyRef.current(text, true), []);
  // 進数入力モード中は、演算子・小数点・括弧を全面的に無効化し（16進の桁のまま演算に入ると評価器が
  // 解釈できないため。まず=で10進へ確定させる）、数字キーはその基数で使えない桁だけを無効化する。
  const isKeyDisabledForBaseInput = useCallback(
    (key: string) => baseInputMode !== null && (BASE_INPUT_DISABLED_KEYS.includes(key) || (/^[0-9]$/.test(key) && !isBaseDigitAllowed(key, baseInputMode))),
    [baseInputMode],
  );
  const moveCaretRef = useRef(moveCaret);
  const toggleKeyboardInputRef = useRef(toggleKeyboardInput);
  useEffect(() => {
    moveCaretRef.current = moveCaret;
    toggleKeyboardInputRef.current = toggleKeyboardInput;
  });
  const stableMoveCaret = useCallback((delta: 1 | -1) => moveCaretRef.current(delta), []);
  const stableToggleKeyboardInput = useCallback(() => toggleKeyboardInputRef.current(), []);
  const applyTargetUnitRef = useRef(applyTargetUnit);
  useEffect(() => {
    applyTargetUnitRef.current = applyTargetUnit;
  });
  const selectSampleRef = useRef(selectSample);
  const restoreHistoryRef = useRef(restoreHistory);
  const exportHistoryRef = useRef(exportHistory);
  useEffect(() => {
    selectSampleRef.current = selectSample;
    restoreHistoryRef.current = restoreHistory;
    exportHistoryRef.current = exportHistory;
  });
  const stableSelectSample = useCallback((sample: SampleCalculation) => selectSampleRef.current(sample), []);
  const stableRestoreHistory = useCallback((entry: (typeof history)[number]) => restoreHistoryRef.current(entry), []);
  const stableExportHistory = useCallback(() => void exportHistoryRef.current(), []);
  const stableApplyTargetUnit = useCallback((symbol: string) => {
    hasUserInteractedRef.current = true;
    applyTargetUnitRef.current(symbol);
  }, []);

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
    const caretNode = <ExpressionCaret colors={colors} key="caret" />;
    caretPreview.pieces.forEach((piece, index) => {
      const { segment } = piece;
      const isUnresolved = segment.kind === "unknown-unit" || segment.kind === "unknown-identifier";
      const style = segment.kind === "unit" ? styles.tokenUnit
        : isUnresolved ? styles.tokenUnknown
        : segment.kind === "identifier" ? styles.tokenIdentifier
        : segment.kind === "number" ? styles.tokenNumber
        : styles.tokenOperator;
      // キャレットは「その一片の手前」に入る。文字の間に挟み込む形にすることで、
      // 等幅フォントの文字幅を自前で計算しなくても位置が必ず合う。
      if (caretPreview.caretIndex === index) nodes.push(caretNode);
      const selectedStyle = piece.selected ? styles.tokenSelected : null;
      const key = `${piece.start}-${index}`;
      if (!isUnresolved) {
        nodes.push(
          <ExpressionPiece
            key={key}
            length={piece.text.length}
            onPlaceCaret={placeCaretFromTap}
            proportional
            start={piece.start}
            style={selectedStyle}
          >
            <Text style={[style, piece.selected && styles.tokenSelectedText]}>{piece.text}</Text>
          </ExpressionPiece>,
        );
        return;
      }
      // 単位の書き間違いだけをタップで修正できるようにする。定数・関数の未定義参照は
      // 単位の候補を出しても意味がないため、見た目だけ知らせて修正候補は出さない。
      // 警告アイコンは分割後の最後の一片だけに出す（キャレットが単位の途中に来たときに
      // アイコンが2つ並ばないようにする）。
      const icon = piece.isSegmentEnd
        ? <IconSymbol name="exclamationmark.triangle.fill" size={13} color={colors.error} />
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
            ? () => { setFixSelection({ start: segment.start, end: segment.end, text: segment.text }); setKeyboardTool("units"); }
            : undefined}
          proportional={false}
          start={piece.start}
          style={({ pressed }) => [styles.tokenUnknownWrap, selectedStyle, pressed && styles.pressed]}
        >
          <Text style={style}>{piece.text}</Text>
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

  const historySheet = useMemo(
    () => (
        <View style={styles.modalBackdrop}><View style={sheetStyle}><View style={styles.sheetHeader}><View style={styles.sheetHeaderMain}><Text style={styles.sheetTitle}>{copy.savedHistory}</Text><Text style={styles.sheetSubtitle}>{copy.historyHint}</Text></View><Pressable accessibilityLabel={copy.close} onPress={() => setShowHistory(false)} style={styles.closeHelp}><IconSymbol name="xmark" size={20} color={colors.muted} /></Pressable></View><View style={styles.historyActions}><Pressable onPress={stableExportHistory} style={({ pressed }) => [styles.exportHistoryButton, pressed && styles.pressed]}><IconSymbol name="square.and.arrow.up" size={15} color={colors.primary} /><Text style={styles.exportHistoryText}>CSV</Text></Pressable><Pressable onPress={() => void clearHistory()} style={({ pressed }) => [styles.clearHistoryButton, pressed && styles.pressed]}><Text style={styles.clearHistoryText}>{copy.clear}</Text></Pressable></View>{visibleHistory.length ? <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalList}>{visibleHistory.map((entry, index) => <Pressable key={entry.id} onPress={() => { stableRestoreHistory(entry); setShowHistory(false); }} style={({ pressed }) => [styles.historyRow, pressed && styles.cardPressed]}><View style={styles.historyExpressionWrap}><Text style={styles.historyAutoSymbol}>a{index + 1}</Text><Text numberOfLines={1} style={styles.historyExpression}>{entry.expression}</Text></View><Text numberOfLines={1} style={styles.historyResult}>{entry.resultText}</Text></Pressable>)}</ScrollView> : <View style={styles.emptyState}><IconSymbol name="clock" size={22} color={colors.muted} /><Text style={styles.emptyStateTitle}>{copy.noHistory}</Text><Text style={styles.emptyStateText}>{copy.noHistoryHint}</Text></View>}</View></View>
    ),
    [clearHistory, colors, copy, sheetStyle, stableExportHistory, stableRestoreHistory, styles, visibleHistory],
  );

  /**
   * ブックマーク（計算ノートへ）とコピー。**置き場所が2つある**——縦に余裕のある段階では
   * 見出し行の右、畳む段階では数字と同じ行の右。**同じ要素を2箇所に書かないため**にここで組む。
   */
  const resultActionsRow = baseInputMode === null && display ? (
    <View style={styles.resultActions}>
      <Pressable accessibilityLabel={copy.saveTemplate} onPress={() => router.push({ pathname: "/constants", params: { notebookExpression: expression, notebookUnit: targetUnit } })} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        <IconSymbol name="bookmark.fill" size={14} color={colors.primary} />
      </Pressable>
      <Pressable accessibilityLabel={copy.copy} onPress={() => void copyCalculation()} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
        <IconSymbol name="doc.on.doc" size={14} color={colors.primary} />
      </Pressable>
    </View>
  ) : null;

  // 結果カードの単位チップ列。**値が変わっても候補は変わらない**（次元が同じなら同じ並び）ので、
  // 数字を1文字打つたびに作り直さない。キーパッド・編集キー行と同じ理由。
  const isFallbackUnit = Boolean(display?.isFallback);
  const conversionChipRail = useMemo(
    () => (
                    <ScrollView contentContainerStyle={styles.conversionRail} horizontal key={conversionUnits.join(",")} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}>
        <Pressable accessibilityLabel={copy.noUnit} onPress={() => stableApplyTargetUnit("")} style={({ pressed }) => [styles.convertChip, siChipActive && styles.convertChipActive, pressed && styles.pressed]}>
          <Text style={[styles.convertChipText, siChipActive && styles.convertChipTextActive]}>SI</Text>
        </Pressable>
        {conversionUnits.map((symbol) => (
          <Pressable accessibilityLabel={symbol} key={symbol} onPress={() => stableApplyTargetUnit(symbol)} style={({ pressed }) => [styles.convertChip, displayUnit === symbol && !isFallbackUnit && styles.convertChipActive, pressed && styles.pressed]}>
            <Text style={[styles.convertChipText, displayUnit === symbol && !isFallbackUnit && styles.convertChipTextActive]}>{symbol}</Text>
          </Pressable>
        ))}
      </ScrollView>
    ),
    [conversionUnits, copy, displayUnit, isFallbackUnit, siChipActive, stableApplyTargetUnit, styles],
  );

  return (
    <ScreenContainer className="px-4" containerClassName="bg-background">
      <View style={styles.screen}>
        {/* 広告はキーパッドの直上ではなく画面の最上部に置く。下に置くと、数字キーへ伸ばした指の
            すぐ先に「インストール」ボタンが並んで誤タップしやすく、入力欄と結果カードの間に
            割り込んで読む流れも切る（実機で指摘された）。 */}
        <CalculatorBannerAd />
        <View style={styles.inputCard}>
          {/* 色分けしたトークン列そのものが入力欄。かつては TextInput の下に同じ式のプレビュー行を
              別に並べていたが、同じ式が2段に出るうえ、TextInput はフォーカスが外れるとキャレットを
              描かないので「次に何がどこへ入るか」はプレビュー行にしか出ていなかった。1枚にまとめ、
              キャレットはフォーカスの有無に関わらずこちらで描く。 */}
          <View style={styles.inputRow}>
            <Pressable
              // 文字の無い余白をタップしたときは末尾へ。一片の上をタップしたときは
              // ExpressionPiece 側が先に応答するので、ここには来ない。
              onPress={() => placeCaretFromTap(expression.length)}
              style={styles.expressionDisplay}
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
                      <ExpressionCaret colors={colors} />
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
              </View>
            </Pressable>
            {/* OSのキーボードの受け口。キーパッドには英字が無く、定数名（R = 4.7kΩ）や単位名は
                OSのキーボードでしか打てないので、入力欄そのものは消さずに1×1の透明な要素として
                残す（showSoftInputOnFocus={false} で塞ぐと、その打ち込みができなくなる）。
                値・選択範囲・改行での確定は従来どおりこの TextInput が持ち、見た目だけを
                左のトークン列が担当する。position:absolute なので行の高さには影響しない。
                **表示欄をタップしてもここへはフォーカスしない**（ネイティブでキーボードが
                キーパッドを覆うため。Webだけは物理キーボードのために従来どおり移す）。
                出すのは編集キー行のキーボードキーだけで、その点灯はここの onFocus/onBlur が決める。 */}
            <TextInput
              ref={expressionInputRef}
              value={expression}
              onChangeText={(rawText) => {
                markUserInteraction();
                // 日本語IMEのままだと全角の ｍ・３ が入り式として通らない。受け口で半角に揃える。
                const text = toHalfWidthAscii(rawText);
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
                const next = event.nativeEvent.selection;
                setSelection(next);
                // キャレットが記録した位置から離れたら接頭語の記録を捨てる（戻ってきても復活しない）。
                // ここだけは無条件に捨てられない——挿入直後の pendingSelection の反映でもこの
                // ハンドラが呼ばれるので、そのときはまだ有効な記録を消してしまう。
                setPrefixEntry((current) => (prefixEntryStillValid(current, expression, next) ? current : null));
              }}
              // 挿入直後だけキャレットを強制する。それ以外は selection を渡さず、
              // ユーザー自身のカーソル操作（タップ・ドラッグ選択）と競合しないようにする。
              selection={pendingSelection ?? undefined}
              onSubmitEditing={() => submitCalculation()}
              onFocus={() => setIsKeyboardInputActive(true)}
              onBlur={() => setIsKeyboardInputActive(false)}
              autoCapitalize="none"
              autoCorrect={false}
              caretHidden
              returnKeyType="done"
              accessibilityLabel={t("expression")}
              style={styles.hiddenExpressionInput}
            />
            {/* **`=` ではなくアイコンにしてある**（2026-09-22。利用者からの指摘）。結果は打つそばから
                出ているので、このボタンが実際にやるのは**確定＝履歴に残す・定数定義を保存する・
                エラーを出す**の3つだけ。`=` という字面は「押すと計算される」と読めてしまい、実際の
                役割と食い違っていた。保存のアイコン（`square.and.arrow.down`）にして、読み上げと
                撮影スクリプトが引くラベルも `copy.saveCalculation` に変えてある。 */}
            <Pressable accessibilityLabel={copy.saveCalculation} onPress={() => submitCalculation()} style={({ pressed }) => [styles.calculateButton, pressed && styles.pressed]}>
              <IconSymbol name="square.and.arrow.down" size={22} color={colors.onPrimary} />
            </Pressable>
          </View>

          {baseInputMode !== null ? (
            // 入力中の基数を切り替えるバー。入力欄の真下に置き、結果カードの表示用チップとは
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

          {/* 単位の候補は**入力欄のすぐ下**に出す。候補は「いま打っている式のどこをどう変えるか」を
              示すものなので、キーパッドの直上に置くと式から離れて何の候補か分かりにくい
              （利用者からの指摘）。中身は計算ノートと共用の UnitRail で、この画面が足すのは
              右端の進数入力の入口だけ。 */}
          {showUnitRail ? (
            <UnitRail
              categoriesPlacement="below"
              language={language}
              onApply={applyUnitCandidate}
              onOpenSearch={() => openUnitPicker("insert")}
              state={unitRail}
              trailing={
                /* 進数入力の入口。横スクロールするレールの隣に置くので、使わない人には縦幅を増やさない。
                   式が空か10進の整数のときだけ押せる（途中式からは基数を読み替えようが無いため）。
                   単位まわりのボタン（primary色の角丸四角）と同じ見た目にすると「単位検索の仲間」に
                   見えてしまうため、進数チップ（DEC/BIN/OCT/HEX）と同じwarning系の丸ピルにして、
                   レールの一番右＝単位の導線の外側に置いている。 */
                <Pressable
                  accessibilityLabel={copy.baseInput}
                  disabled={!canStartBaseInput}
                  onPress={toggleBaseInput}
                  style={({ pressed }) => [styles.baseEntryButton, !canStartBaseInput && styles.keyDisabled, pressed && styles.pressed]}
                >
                  <Text style={styles.baseEntryText}>0x</Text>
                </Pressable>
              }
            />
          ) : null}

        </View>
        {/* **結果の数字はスクロールの外に固定する。** `middle` は画面で唯一伸縮する場所なので、
            結果カードを丸ごとスクロールへ入れると、低い端末・大きい文字の設定では「カードの
            見出し行しか入らない＝数字はスクロールしないと見えない」状態になる（実機で報告された）。
            カードを上下に割り、**主表示（数字・診断・案内）までを固定部**、単位チップから下と
            履歴・サンプルをスクロール部にする。枠と背景は同じ値なので、見た目は従来どおり1枚のカード。
            **この2つを1つの ScrollView に戻さないこと。** */}
        <View style={styles.middle}>
          <View style={[styles.resultCard, hasResultBody ? styles.resultCardHead : null, resultMode === "diagnosis" ? styles.resultCardShrink : null]}>
            {/* 見出し行は約28dpを**数字より上**に積む。縦が足りない段階では行ごと畳み、
                アイコンは数字と同じ行の右端へ移す（消すとコピーが押せなくなる）。 */}
            {layout.showResultCardLabel ? (
              <View style={styles.resultHeader}>
                <Text style={styles.cardLabel}>{t("result")}</Text>
                {resultActionsRow}
              </View>
            ) : null}
            <View style={[styles.resultMainRow, resultMode === "diagnosis" ? styles.resultMainRowShrink : null]}>
              <View style={styles.resultMain}>
              {baseInputParse && baseInputParse.status === "ok" ? (
                // 進数入力モード中は通常の量（display）を経由しない。生の桁が偶然そのまま10進数として
                // 解釈できてしまうケース（例: 2進の"1010"は10進としても妥当）があり、そちらを見せると
                // 「今どの基数で打っているか」と画面表示が食い違うため、常にparseBaseInputの結果だけを見せる。
                //
                // 出すのは常に10進へ直した値。入力中の基数は入力欄の下のバーが示すので、
                // ここに基数チップは出さない（10進の値を出しながらHEXが光る食い違いを避ける）。
                <Animated.Text numberOfLines={2} adjustsFontSizeToFit style={[styles.resultValue, resultAnimatedStyle]}>
                  {baseInputParse.value}
                </Animated.Text>
              ) : resultMode === "value" && display ? (
                <>
                  {valueForm === "exact" && exactValue ? (
                    // 厳密な形はKaTeXで描く。分数の横棒と根号は文字の並びでは表現できず、
                    // 「√3/2」のような一列表記だと √(3/2) と読み違えられるため。
                    // 単位は数式の外にTextで並べる（単位記号には ² や ° が混ざり、LaTeXの
                    // text命令に入れると環境によって描けない文字が出るため）。
                    <View style={[styles.exactValueRow, isStackedExactValue && styles.exactValueRowStacked]}>
                      {/* \displaystyle を付けないと分数が本文サイズ（text style）で小さく組まれ、
                          隣の小数表示より明らかに小さく見える。displayMode自体は中央寄せ・上下の
                          余白が付いて結果カードの詰まった配置に合わないので false のままにする。 */}
                      <LatexView
                        latex={resultLatex(exactValue.latex)}
                        color={colors.primaryStrong}
                        fontSize={exactFontSize / KATEX_EM_SCALE}
                        displayMode={false}
                        fitContent
                        mathsfFontFamily={mono}
                        mathsfFontWeight={700}
                      />
                      {display.unitLabel ? (
                        <Text style={[styles.exactValueUnit, isStackedExactValue ? styles.exactValueUnitStacked : null]}>{display.unitLabel}</Text>
                      ) : null}
                    </View>
                  ) : roundedValue ? (
                    // **有効数字・科学表記はKaTeXで描かない。** 上付き数字はUnicodeにあるので
                    // 小数表示とまったく同じ Text（等幅700）で出せる。以前はLaTeXで
                    // 組んでいて、チップを押した瞬間に字体と大きさが変わって見えた（実機で指摘された）。
                    // 分数・根号（厳密値）は文字の並びで表せないので、そちらだけKaTeXのまま。
                    <>
                      {/* **上付き数字（`⁻⁵`）を1つのTextに混ぜないこと。** 等幅フォント（Menlo /
                          monospace）は U+207B・U+2070-2079 を持たないので、プラットフォームの
                          フォールバックが等倍で描き、`2.5×10 − 5` と読める絵になる（実機で
                          「小数表示と高さが変わる」と報告された。Webのスクショでも再現した）。
                          指数だけ別のTextにして、小さい字で上へ寄せる。**コピーは従来どおり
                          `text`（Unicode表記）を渡す**ので、貼り付け先では `2.5×10⁻⁵` のまま。 */}
                      {valueForm === "scientific" && scientificValue ? (
                        // **`adjustsFontSizeToFit` と `numberOfLines` は付けないこと。** パートごとに
                        // 別の Text なので縮小率がばらばらになり、仮数と単位で字の大きさが食い違う。
                        // 長い値は行を折り返して受ける（小数表示が2行になるのと同じ）。
                        <View style={styles.scientificRow}>
                          <Animated.Text style={[styles.resultValue, styles.scientificPart, resultAnimatedStyle]}>
                            {`${scientificValue.mantissa}×10`}
                          </Animated.Text>
                          <Animated.Text style={[styles.resultExponent, resultAnimatedStyle]}>
                            {/* マイナスは U+2212（数式用）。ハイフンだと字幅が細くて指数に見えない。 */}
                            {scientificValue.exponent < 0 ? `−${Math.abs(scientificValue.exponent)}` : String(scientificValue.exponent)}
                          </Animated.Text>
                          {display.unitLabel ? (
                            <Animated.Text style={[styles.resultValue, styles.scientificPart, resultAnimatedStyle]}>
                              {` ${display.unitLabel}`}
                            </Animated.Text>
                          ) : null}
                        </View>
                      ) : (
                        <Animated.Text numberOfLines={2} adjustsFontSizeToFit style={[styles.resultValue, resultAnimatedStyle]}>
                          {roundedValue.text}
                          {display.unitLabel ? ` ${display.unitLabel}` : ""}
                        </Animated.Text>
                      )}
                      {/* 丸める前の値と桁数を小さく併記する。桁が落ちていなくても桁数だけは出す
                          （`0.90` の末尾の0が「2桁である」という主張だと分かるようにするため）。 */}
                      {roundedValue.roundedFrom || roundedValue.significantDigits !== null ? (
                        <Text style={styles.roundedFromText}>
                          {roundedValue.roundedFrom ? `${roundedValue.roundedFrom}${display.unitLabel ? ` ${display.unitLabel}` : ""}` : ""}
                          {roundedValue.roundedFrom && roundedValue.significantDigits !== null ? " · " : ""}
                          {roundedValue.significantDigits !== null ? copy.significantDigits(roundedValue.significantDigits) : ""}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <Animated.Text numberOfLines={2} adjustsFontSizeToFit style={[styles.resultValue, resultAnimatedStyle]}>
                        {activeBase !== 10 && resultBaseParts ? (
                          <>
                            {resultBaseParts.sign}
                            <Text style={{ color: colors.warning }}>{resultBaseParts.prefix}</Text>
                            {resultBaseParts.digits}
                          </>
                        ) : (
                          display.value
                        )}
                      </Animated.Text>
                      {/* 表示桁の上限で切り詰めたときは、切り詰めていない値を小さく併記する
                          （有効数字の丸めと同じ見せ方）。基数表示中は整数なので出さない。 */}
                      {activeBase === 10 && displayDigitsNote ? (
                        <Text style={styles.roundedFromText}>
                          {displayDigitsNote}
                          {display.unitLabel ? ` ${display.unitLabel}` : ""}
                        </Text>
                      ) : null}
                    </>
                  )}
                  {timeBreakdown ? <Text style={styles.roundedFromText}>{timeBreakdown}</Text> : null}
                </>
              ) : resultMode === "diagnosis" ? (
                // 式の意味の誤り（次元不一致・使えない単位・ゼロ除算…）はここでリアルタイムに説明する。
                // 結果カードの中に出すので、= を押したときのエラー帯のようにレイアウトが跳ねない。
                // **診断文だけはこの中でスクロールさせる。** 主表示を固定部に置いた以上、
                // 文が長いと固定部がそのぶん伸び、`middle` の overflow: hidden で**最後の行が
                // 切れて読めなくなる**（実測: 360×400・独語の次元不一致で最終行が欠けた）。
                // 数字と違って診断は「読むもの」なので、収まらないぶんはスクロールで受ける
                // （CodeRabbitが#84で🟡として検出）。
                <ScrollView style={styles.diagnosisScroll} contentContainerStyle={styles.diagnosisWrap} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                  <IconSymbol name="exclamationmark.triangle.fill" size={15} color={colors.error} />
                  <View style={styles.diagnosisBody}>
                    <Text style={styles.diagnosisText}>{visibleDiagnosis}</Text>
                    {analysis.unresolved.some((segment) => segment.kind === "unknown-unit") ? <Text style={styles.diagnosisHint}>{copy.fixTap}</Text> : null}
                  </View>
                </ScrollView>
              ) : resultMode === "incomplete" ? (
                // 書きかけ（末尾が演算子・閉じ括弧待ち）。間違いではないので案内だけ出す。
                <Text style={styles.emptyResult}>{copy.incompleteHint}</Text>
              ) : (
                // 通常の空状態と「進数入力モードだが変換できる桁がまだ無い（空・不正な桁）」の
                // どちらもここに来る。入力モード中はエラーを出さない方針なので文言は変えない。
                <Text style={styles.emptyResult}>{copy.emptyResult}</Text>
              )}
              </View>
              {layout.showResultCardLabel ? null : resultActionsRow}
            </View>
          </View>

          <ScrollView ref={resultScrollRef} showsVerticalScrollIndicator={false} style={styles.middleScroll} contentContainerStyle={styles.middleContent} keyboardShouldPersistTaps="handled">
            {hasResultBody ? (
              <View style={styles.resultCardBody}>
                {resultMode === "value" && display ? (
                  <>
                    {/* 表示単位の次元が合わずSI表記へフォールバックしているときは、選択中の単位チップ
                        （例 cm）を光らせたままにすると、値がm/sなのにcmが選ばれているように見えて
                        食い違う。フォールバック中はSIチップの方を点灯させる。 */}
                    <View style={styles.conversionRow}>
                      {/* key は候補の記号列。単位レールと同じ理由で、並びが変わったら
                          ScrollView を作り直して範囲外に残った横スクロール位置を捨てる
                          （railScrollKey の注記を参照）。ここは長さ（11件）で右端まで
                          スクロールしたあと電圧（3件）の結果に変えると、チップ列が空に
                          見えて表示単位を選ぶ主導線が消える。SIチップは常に先頭で固定なので
                          conversionUnits だけを key にすれば足りる。 */}
                      {conversionChipRail}
                      <Pressable accessibilityLabel={copy.outputUnit} onPress={() => openUnitPicker()} style={({ pressed }) => [styles.convertMore, pressed && styles.pressed]}>
                        <Text style={styles.convertMoreText}>{copy.more}</Text>
                        <IconSymbol name="chevron.right" size={11} color={colors.primary} />
                      </Pressable>
                    </View>
                    {baseChipsRow}
                    {valueFormRow}
                    {comparisonRows.length > 1 ? (
                      <View style={styles.comparisonSection}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={copy.compareUnits}
                          accessibilityState={{ expanded: showComparison }}
                          onPress={() => setShowComparison((prev) => !prev)}
                          style={({ pressed }) => [styles.comparisonToggle, pressed && styles.pressed]}
                        >
                          <Text style={styles.comparisonToggleText}>{copy.compareUnits}</Text>
                          <IconSymbol name={showComparison ? "chevron.up" : "chevron.right"} size={11} color={colors.primary} />
                        </Pressable>
                        {showComparison ? (
                          <>
                            <Text style={styles.comparisonHint}>{copy.compareUnitsHint}</Text>
                            <View style={styles.comparisonTable}>
                              {comparisonRows.map((row) => (
                                <Pressable
                                  key={row.symbol}
                                  accessibilityLabel={`${row.label} ${row.value}`}
                                  onPress={() => { markUserInteraction(); applyTargetUnit(row.symbol); }}
                                  style={({ pressed }) => [styles.comparisonRow, row.isActive && styles.comparisonRowActive, pressed && styles.pressed]}
                                >
                                  <Text style={[styles.comparisonRowLabel, row.isActive && styles.comparisonRowLabelActive]}>{row.label}</Text>
                                  <Text numberOfLines={1} style={[styles.comparisonRowValue, row.isActive && styles.comparisonRowValueActive]}>{row.value}</Text>
                                </Pressable>
                              ))}
                            </View>
                          </>
                        ) : null}
                      </View>
                    ) : null}
                    <View style={styles.siRow}>
                      <Text style={styles.siLabel}>{copy.siBase}</Text>
                      <Text numberOfLines={1} selectable style={styles.siValue}>{display.si}</Text>
                    </View>
                    {displayUnit && targetUnitRegistration.status !== "registered" ? (
                      <Text style={styles.registrationNote}>{targetUnitRegistration.status === "supported" ? `${displayUnit} · ${copy.supported}` : `${displayUnit} · ${copy.unknown}`}</Text>
                    ) : null}
                    {display.error ? <Text style={styles.errorText}>{display.error}</Text> : null}
                  </>
                ) : (
                  <>
                    {baseInputMode === null && !expression.trim() ? (
                      // 空状態の「まず1つ試す」。式が空なので確認ダイアログ無しで即適用する。
                      <View style={styles.quickStartList}>
                        <Text style={styles.quickStartLabel}>{copy.quickStartTitle}</Text>
                        {QUICK_START.map((item) => (
                          <Pressable
                            accessibilityLabel={item.expression}
                            key={item.id}
                            onPress={() => applyQuickStart(item.expression)}
                            style={({ pressed }) => [styles.quickStartRow, pressed && styles.cardPressed]}
                          >
                            <Text style={styles.quickStartExpression}>{item.expression}</Text>
                            <Text numberOfLines={2} style={styles.quickStartHint}>
                              {copy[item.hintKey]}
                            </Text>
                            <IconSymbol name="chevron.right" size={11} color={colors.primary} />
                          </Pressable>
                        ))}
                      </View>
                    ) : null}
                    <Pressable accessibilityLabel={copy.outputUnit} onPress={() => openUnitPicker()} style={({ pressed }) => [styles.presetOutputUnit, pressed && styles.pressed]}>
                      <Text style={styles.presetOutputUnitLabel}>{copy.outputUnit}</Text>
                      <View style={styles.presetOutputUnitValueWrap}>
                        <Text style={styles.presetOutputUnitValue}>{targetUnit.trim() || "SI"}</Text>
                        <IconSymbol name="chevron.right" size={11} color={colors.primary} />
                      </View>
                    </Pressable>
                  </>
                )}
              </View>
            ) : null}

            {/* **= のエラー帯は結果カードの下。** 固定部より上へ置くと、いちばん見えなければ
                ならない数字がその帯のぶん枠の外へ押し出される。帯が出る場面は主表示が診断・
                空案内になっていることがほとんどで、そのときカードの下半分は無いので帯が
                すぐ下に来る。 */}
            {error ? (
              <Animated.View style={[styles.messageError, errorAnimatedStyle]}>
                <Text style={styles.messageErrorText}>{error}</Text>
                {analysis.unresolved.length ? <Text style={styles.messageHint}>{copy.fixTap}</Text> : null}
              </Animated.View>
            ) : null}

            {notice ? <View style={styles.messageSuccess}><Text style={styles.messageSuccessText}>{notice}</Text></View> : null}

            {history.length ? (
              // 一覧を埋め込むと件数分スクロール量が増え、結果カードが画面外へ押し出されるため、
              // ここでは常に1行の入口だけを置き、閲覧・復元はダイアログ（showHistory）に任せる。
              <Pressable accessibilityLabel={copy.savedHistory} onPress={() => setShowHistory(true)} style={({ pressed }) => [styles.historyBar, pressed && styles.cardPressed]}>
                <View style={styles.historyBarLabel}>
                  <IconSymbol name="clock.arrow.circlepath" size={13} color={colors.muted} />
                  <Text style={styles.cardLabel}>{copy.history}</Text>
                </View>
                <Text numberOfLines={1} style={styles.historyBarLatest}>
                  {history[0].expression} = {history[0].resultText}
                </Text>
                <Text style={styles.historyBarCount}>{history.length} ›</Text>
              </Pressable>
            ) : null}
            {/* サンプルは式を丸ごと置き換える破壊的な操作なので、キーパッドの延長ではなく
                「ここから始める」導線として控えめに独立させる（数学とはデザインを分ける）。
                **履歴バーの直下＝結果の並びの末尾に置く。** キーパッドとの間に置くと、開いている
                パネルの高さが変わるたびにボタンが上下に動いて狙いが外れる（実機で指摘された）。 */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.startRail} keyboardShouldPersistTaps="handled" style={styles.startRailWrap}>
              <Pressable onPress={() => setShowSamples(true)} style={({ pressed }) => [styles.toolButton, pressed && styles.pressed]}>
                <IconSymbol name="book.fill" size={13} color={colors.primary} />
                <Text style={styles.toolButtonText}>{copy.samples}</Text>
              </Pressable>
            </ScrollView>
          </ScrollView>
        </View>

        {/* 入力欄をタップせずに式を組み立てられるようにする行。キャレット移動は進数入力モード中も
            使えるが、べき乗まわりは桁以外を受け付けないモードなので無効にする（pressKey 側でも弾く）。
            数学ボタンもこの行に入れてある（単独の行にすると 360×640 の端末でキーパッド下段の
            「. 0 ⌫ =」が画面外へ押し出される。行を増やせるのは1行ぶんだけ）。 */}
        {/* 式キーボード（計算ノートと共用）。開いているパネル → ツール行 → キーパッド。「単位」パネルに
            入るのは接頭語キーだけで、単位の候補は入力欄の直下に出す（showUnitRail の注記を参照）。 */}
        <ExpressionKeyboard
          language={language}
          layout={layout}
          tool={keyboardTool}
          onToolChange={setKeyboardTool}
          onKey={stablePressKey}
          onInsert={stableInsertText}
          onPrefix={stablePressKey}
          activePrefix={activePrefix}
          onMoveCaret={stableMoveCaret}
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


      <Modal visible={showHistory} transparent animationType="slide" onRequestClose={() => setShowHistory(false)}>{historySheet}</Modal>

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

const createStyles = (colors: ThemeColorPalette, layout: CalculatorLayout) => StyleSheet.create(scaleFontSizes({
  // 画面全体を一枚に収め、縦スクロールを起こさない構成にする。
  screen: { flex: 1, gap: layout.screenGap, paddingBottom: layout.screenPaddingBottom, paddingTop: 2 },

  inputCard: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 16, borderWidth: 1, gap: 5, paddingHorizontal: 12, paddingVertical: 8 },
  inputRow: { alignItems: "center", flexDirection: "row", gap: 10 },
  // 入力欄そのもの。中身は色分けしたトークン列で、TextInput ではない。
  expressionDisplay: { flex: 1, justifyContent: "center", minHeight: layout.inputRowHeight },
  // OSのキーボードの受け口。opacity:0 の1×1で置き、行の高さには影響させない。
  // display:none や width:0 にはしない（フォーカスできなくなり、文字入力の経路が消える）。
  hiddenExpressionInput: { height: 1, left: 0, opacity: 0, position: "absolute", top: 0, width: 1 },
  // 式のどこが数値・単位・未登録なのかを一目で見分けられるようにする。
  expressionTokens: { alignItems: "center", flexDirection: "row", flexWrap: "wrap", rowGap: 2 },
  expressionPlaceholder: { color: colors.placeholder, fontFamily: mono, fontSize: EXPRESSION_FONT_SIZE, fontWeight: "600", lineHeight: EXPRESSION_LINE_HEIGHT },
  tokenNumber: { color: colors.foreground, fontFamily: mono, fontSize: EXPRESSION_FONT_SIZE, fontWeight: "600", lineHeight: EXPRESSION_LINE_HEIGHT },
  // 単位は数値と一目で見分けられるように、文字色だけでなく薄い下地も敷く（明るいテーマでは
  // primary と foreground のコントラスト差だけでは弱かった）。**左右のpadding・marginは足さないこと**——
  // ExpressionPiece はタップ位置を「要素の幅に対する割合 × 文字数」で何文字目かに直すので、
  // 文字の幅と要素の幅がずれるとキャレットが打った場所と違う位置に入る。
  tokenUnit: { backgroundColor: colors.primarySurface, borderRadius: 4, color: colors.primary, fontFamily: mono, fontSize: EXPRESSION_FONT_SIZE, fontWeight: "700", lineHeight: EXPRESSION_LINE_HEIGHT },
  tokenIdentifier: { color: colors.warning, fontFamily: mono, fontSize: EXPRESSION_FONT_SIZE, fontWeight: "600", lineHeight: EXPRESSION_LINE_HEIGHT },
  tokenOperator: { color: colors.muted, fontFamily: mono, fontSize: EXPRESSION_FONT_SIZE, fontWeight: "600", lineHeight: EXPRESSION_LINE_HEIGHT },
  // 範囲選択はキャレットではなく帯で示す（選択中はどこに挿入されるかではなく「何が置き換わるか」が要点）。
  // 単位の下地より濃くして、単位の上に帯が掛かっていることが分かるようにする。
  tokenSelected: { backgroundColor: colors.primaryBorder },
  // 選択の帯の中では単位の下地を消す。残すと帯の上に単位の色が重なって、どこを選んでいるのかが
  // 単位だけ読み取れなくなる。文字色も帯の上で読める濃さ（primaryStrong）にする——ダークテーマの
  // 単位の色（primary）を帯（primaryBorder）に載せるとコントラストが3:1を割る。
  tokenSelectedText: { backgroundColor: "transparent", color: colors.primaryStrong },
  tokenUnknownWrap: { alignItems: "center", backgroundColor: colors.errorSurface, borderColor: colors.errorBorder, borderRadius: 5, borderWidth: 1, flexDirection: "row", gap: 2, paddingHorizontal: 3 },
  tokenUnknown: { color: colors.error, fontFamily: mono, fontSize: EXPRESSION_FONT_SIZE, fontWeight: "700", lineHeight: EXPRESSION_LINE_HEIGHT, textDecorationLine: "underline" },
  calculateButton: { alignItems: "center", backgroundColor: colors.primaryFill, borderRadius: 11, height: layout.inputRowHeight, justifyContent: "center", width: 52 },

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

  // 画面の中で唯一縮む場所（結果カードはこの中でスクロールする）。キーパッドは縮まないので、
  // 入力欄が2行に折り返したり文字サイズの設定で上が伸びたりしたぶんはここが吸収する。
  // 下限は端末の高さと文字の拡大率で決まる（lib/calculator-layout.ts。基準は従来どおり56で、
  // 低い端末・大きい文字ほど下げてキーパッドを画面内に残す）。
  // overflow: hidden が無いと、下限まで縮んだときに結果カードが枠からはみ出して編集キーの行に
  // 重なる（Webで実測。ネイティブでは切り取られるがWebは既定でvisible）。
  middle: { flexGrow: 1, flexShrink: 1, minHeight: layout.middleMinHeight, overflow: "hidden" },
  // **カードの上半分（＝結果の数字まで）は縮ませない。** ここが縮むと、いちばん見えなければ
  // ならないものが最初に切れる。伸縮は下の middleScroll に任せる。
  //
  // **flexShrink を 1 のままにしないこと。** 診断を出している間は固定部も縮む側に回るので
  // （resultCardShrink）、1 どうしだと按分されて**両方が同時に縮む**——結果、サンプルボタンの
  // 1行を残すために診断文の最後の行が切れる（実測: 360×400・独語）。大きい値にしておくと
  // こちらが先に 0 まで縮み、二次的な導線（履歴・サンプル）を畳んでから固定部を縮める順になる。
  middleScroll: { flexGrow: 1, flexShrink: 100 },
  middleContent: { gap: 7 },
  resultCard: { backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder, borderRadius: 16, borderWidth: 1, flexShrink: 0, paddingHorizontal: 13, paddingVertical: layout.resultCardPaddingVertical },
  // 上半分と下半分は**枠と背景が同じ1枚のカード**に見せる。境目の角丸と枠だけを落とし、
  // 下半分は中身が下端から出入りするので上の枠を持たない（スクロールすると上半分の裏へ潜る）。
  resultCardHead: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0, paddingBottom: 0 },
  resultCardBody: {
    backgroundColor: colors.primarySurface,
    borderColor: colors.primaryBorder,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    borderTopWidth: 0,
    borderWidth: 1,
    paddingBottom: layout.resultCardPaddingVertical,
    paddingHorizontal: 13,
    paddingTop: 2,
  },
  resultHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  // 見出し行を畳む段階では、数字（flex:1）とアイコン列を同じ行に並べる。
  resultMainRow: { alignItems: "flex-start", flexDirection: "row", gap: 6 },
  // 診断を出している間だけ、固定部を middle の高さに収まるまで縮ませる（中身は下の
  // diagnosisScroll がスクロールで受ける）。**数字のときは縮ませないこと**——あちらは
  // 一目で読むものなので、1行ぶんは必ず見えていなければならない。
  resultCardShrink: { flexShrink: 1 },
  // row の cross-axis（＝縦）は align で決まる。stretch にしないと中の ScrollView が
  // 内容の高さのまま伸びて、親を縮めた意味が無くなる。
  resultMainRowShrink: { alignItems: "stretch", flexShrink: 1 },
  resultMain: { flexShrink: 1, flexGrow: 1, minWidth: 0 },
  cardLabel: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase" },
  resultActions: { alignItems: "center", flexDirection: "row", gap: 6 },
  iconButton: { alignItems: "center", backgroundColor: colors.surface, borderRadius: 8, height: 28, justifyContent: "center", width: 32 },
  // 結果は画面で最も大きい文字にする（式19px・キー18pxに対して28pxでは、下に並ぶチップに埋没していた）。
  resultValue: { color: colors.primaryStrong, fontFamily: mono, fontSize: layout.resultValueFontSize, fontWeight: "700", marginTop: 2, minHeight: layout.resultValueMinHeight },
  emptyResult: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 6 },
  presetOutputUnit: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  presetOutputUnitLabel: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  presetOutputUnitValueWrap: { alignItems: "center", flexDirection: "row", gap: 2 },
  presetOutputUnitValue: { color: colors.primary, fontFamily: mono, fontSize: 13, fontWeight: "800" },
  quickStartList: { gap: 6, marginTop: 10 },
  quickStartLabel: { color: colors.muted, fontSize: 11, fontWeight: "700" },
  quickStartRow: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.primaryBorder, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 10, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  quickStartExpression: { color: colors.primaryStrong, fontFamily: mono, fontSize: 15, fontWeight: "700" },
  quickStartHint: { color: colors.muted, flex: 1, fontSize: 11, lineHeight: 15 },
  // diagnosisWrap は ScrollView の contentContainerStyle（中身の並べ方）、diagnosisScroll は
  // その外枠（縮む側）。**flexGrow: 0 を明示すること**——付けないと診断が短いときにも
  // 枠が伸びて、下のチップ列との間に空きが出る。
  diagnosisScroll: { flexGrow: 0, flexShrink: 1 },
  diagnosisWrap: { alignItems: "flex-start", flexDirection: "row", gap: 8, marginTop: 6, minHeight: 44 },
  diagnosisBody: { flex: 1 },
  diagnosisText: { color: colors.error, fontSize: 14, fontWeight: "600", lineHeight: 20 },
  diagnosisHint: { color: colors.muted, fontSize: 11, marginTop: 3 },

  // 結果のすぐ下で単位を切り替えられるようにする。
  conversionRow: { alignItems: "center", flexDirection: "row", gap: 6, marginTop: 4 },
  conversionRail: { alignItems: "center", gap: 6, paddingRight: 4 },
  convertChip: { backgroundColor: colors.surface, borderColor: colors.primaryBorder, borderRadius: 9, borderWidth: 1, minHeight: 30, justifyContent: "center", paddingHorizontal: 10 },
  convertChipActive: { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill },
  convertChipText: { color: colors.primary, fontFamily: mono, fontSize: 12, fontWeight: "800" },
  convertChipTextActive: { color: colors.onPrimary },
  convertMore: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.primaryBorder, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 2, minHeight: 30, paddingHorizontal: 8 },
  convertMoreText: { color: colors.primary, fontSize: 11, fontWeight: "800" },

  // 単位比較表（チップ列を縦に開いたもの）。デフォルト折りたたみのトグルと、開いたときの行一覧。
  comparisonSection: { marginTop: 7 },
  comparisonToggle: { alignItems: "center", flexDirection: "row", gap: 6, justifyContent: "space-between", paddingVertical: 2 },
  comparisonToggleText: { color: colors.primary, fontSize: 11, fontWeight: "800" },
  comparisonHint: { color: colors.muted, fontSize: 10, marginTop: 2 },
  comparisonTable: { gap: 1, marginTop: 4 },
  comparisonRow: { alignItems: "center", borderRadius: 8, flexDirection: "row", gap: 8, justifyContent: "space-between", paddingHorizontal: 8, paddingVertical: 6 },
  comparisonRowActive: { backgroundColor: colors.primaryFill },
  comparisonRowLabel: { color: colors.foreground, fontSize: 12, fontWeight: "600" },
  comparisonRowLabelActive: { color: colors.onPrimary },
  comparisonRowValue: { color: colors.foreground, flexShrink: 1, fontFamily: mono, fontSize: 12, fontWeight: "600", textAlign: "right" },
  comparisonRowValueActive: { color: colors.onPrimary },

  // 基数チップは単位チップ（convertChip、primary系）とは別の色にして、単位換算ではなく
  // 「表記の分類」であることを読ませる（tokenIdentifierと同じくwarning系を分類の色として使う）。
  baseChipRow: { flexDirection: "row", gap: 6, marginTop: 4 },
  // 入力欄の直下に出す基数バー。チップ自体は結果カードと同じ見た目を使い、置き場所で役割を分ける。
  baseInputBar: { flexDirection: "row", gap: 6, marginTop: 6 },
  // 上下のpaddingは飾りではない。KaTeXのインライン描画は行ボックスより上下にはみ出すことがあり
  // （分数の分子・根号の上線）、RNのViewは既定でoverflow:hiddenなので余白が無いと上が欠ける。
  // 上下の余白を入れないこと。小数表示（resultValue）は marginTop 2 の直下から文字が始まるので、
  // ここに余白を足すとその分だけ数字のベースラインが下がり、チップを押すたびに値が上下に跳ねる。
  exactValueRow: { alignItems: "center", flexDirection: "row", gap: 6, marginTop: 2, minHeight: layout.resultValueMinHeight },
  // 分数のときだけ余白を戻す。KaTeXのインライン描画は分子・分母が行ボックスの外へはみ出すので、
  // 余白が無いと下のチップ列と接触する（1段の形＝√・π・10ⁿ でははみ出さないので余白は要らない）。
  exactValueRowStacked: { paddingVertical: 4 },
  // 単位ラベルは小数表示（"2.55 mA" の "mA"）と同じ見た目にする。値と同じ36px・700。
  // 分数のときだけ STACKED_RESULT_UNIT_FONT_SIZE を呼び出し側で上書きする。
  exactValueUnit: { color: colors.primaryStrong, fontFamily: mono, fontSize: layout.resultValueFontSize, fontWeight: "700" },
  exactValueUnitStacked: { fontSize: stackedUnitFontSize(layout) },
  // 丸める前の値の併記。結果の値より明らかに小さく・淡くして、主役が丸めた値であることを保つ。
  roundedFromText: { color: colors.muted, fontFamily: mono, fontSize: 12, fontWeight: "600", marginTop: -2 },
  // 科学表記は「仮数×10」と「指数」を別のTextで並べる（上の注記）。行の高さは小数表示と同じに
  // したいので、`resultValue` の minHeight をそのまま効かせ、指数側には高さを持たせない。
  scientificRow: { alignItems: "flex-start", flexDirection: "row", flexWrap: "wrap", minHeight: layout.resultValueMinHeight },
  scientificPart: { minHeight: undefined },
  // 指数は本文の約55%。`lineHeight` を本文の文字サイズの半分にすることで、上端が本文の
  // 上端にそろう（=上付きの位置になる）。**`lineHeight` を明示しないと行ボックスが
  // フォント任せになり、プラットフォームによって上下する。**
  resultExponent: {
    color: colors.primaryStrong,
    fontFamily: mono,
    fontSize: Math.round(layout.resultValueFontSize * 0.55),
    fontWeight: "700",
    lineHeight: Math.round(layout.resultValueFontSize * 0.55),
    marginTop: 2,
  },
  valueFormChip: { backgroundColor: colors.surface, borderColor: colors.primaryBorder, borderRadius: 9, borderWidth: 1, justifyContent: "center", minHeight: 30, paddingHorizontal: 10 },
  valueFormChipActive: { backgroundColor: colors.primarySurface, borderColor: colors.primary },
  valueFormChipText: { color: colors.muted, fontSize: 12, fontWeight: "800" },
  valueFormChipTextActive: { color: colors.primary },
  baseEntryButton: { alignItems: "center", backgroundColor: colors.warningSurface, borderColor: colors.warningBorder, borderRadius: 16, borderWidth: 1, height: 32, justifyContent: "center", paddingHorizontal: 11 },
  baseEntryText: { color: colors.warning, fontFamily: mono, fontSize: 13, fontWeight: "800" },
  baseDoneButton: { alignItems: "center", backgroundColor: colors.primaryFill, borderRadius: 9, height: 30, justifyContent: "center", paddingHorizontal: 12 },
  baseDoneText: { color: colors.onPrimary, fontSize: 11, fontWeight: "800" },
  hintSpacer: { flex: 1 },
  baseChip: { backgroundColor: colors.surface, borderColor: colors.warningBorder, borderRadius: 9, borderWidth: 1, justifyContent: "center", minHeight: 30, paddingHorizontal: 10 },
  baseChipActive: { backgroundColor: colors.warningSurface, borderColor: colors.warning },
  baseChipText: { color: colors.muted, fontFamily: mono, fontSize: 12, fontWeight: "800" },
  baseChipTextActive: { color: colors.warning, fontWeight: "800" },

  siRow: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "space-between", marginTop: 7 },
  siLabel: { color: colors.muted, fontSize: 11 },
  siValue: { color: colors.foreground, flexShrink: 1, fontFamily: mono, fontSize: 12, fontWeight: "600", textAlign: "right" },
  registrationNote: { color: colors.warning, fontSize: 10, marginTop: 4 },
  errorText: { color: colors.error, fontSize: 11, lineHeight: 16, marginTop: 6 },

  messageError: { backgroundColor: colors.errorSurface, borderColor: colors.errorBorder, borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8 },
  messageErrorText: { color: colors.error, fontSize: 12, lineHeight: 17 },
  messageHint: { color: colors.muted, fontSize: 10, marginTop: 3 },
  messageSuccess: { backgroundColor: colors.successSurface, borderColor: colors.successBorder, borderRadius: 10, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 8 },
  messageSuccessText: { color: colors.success, fontSize: 12, lineHeight: 17 },

  startRail: { alignItems: "center", gap: 6, paddingRight: 4 },
  // 縦が足りないときに潰れてボタンが半分に切れるのを防ぐ（縮むのは middle に任せる）。
  startRailWrap: { flexGrow: 0, flexShrink: 0 },
  // サンプルは二次的な導線として控えめに（surfaceSecondary系のまま、アイコンを添えるためrowにする）。
  toolButton: { alignItems: "center", backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderRadius: 9, borderWidth: 1, flexDirection: "row", gap: 5, justifyContent: "center", minHeight: 32, paddingHorizontal: 11 },
  toolButtonText: { color: colors.primary, fontSize: 12, fontWeight: "800" },
  // 常に1行だけの高さで、ダイアログ（showHistory）を開く入口として機能させる。
  historyBar: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 8, minHeight: 40, paddingHorizontal: 11 },
  historyBarLabel: { alignItems: "center", flexDirection: "row", flexShrink: 0, gap: 4 },
  historyBarLatest: { color: colors.foreground, flex: 1, fontFamily: mono, fontSize: 11 },
  historyBarCount: { color: colors.primary, fontSize: 11, fontWeight: "800" },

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
  // 縮むのは画面で唯一伸縮する middle ＝ 結果カードの見える高さなので、その分をここから返す。
  // これ以上詰めると押しやすさ（最小タップ高）を割るので、行を足すときは別の場所から取ること。
  // 接頭語は「単位の文字」なので、単位チップと同じ面の色にして編集キー（枠だけ）と区別する。
  // 数学は文字数が多いので、他の編集キーより少し広く取る（アイコンは外した。1行に収めるため）。
  // minWidth: 0 が無いと、内容幅が flex の割り当てより大きい言語で行からはみ出す。
  hexKeyRow: { flexDirection: "row", gap: layout.keyRowGap, marginTop: layout.keyRowGap },
  hexKey: { alignItems: "center", backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder, borderRadius: 8, borderWidth: 1, flex: 1, justifyContent: "center", minHeight: layout.keyRowMinHeight },
  hexKeyText: { color: colors.primary, fontFamily: mono, fontSize: 13, fontWeight: "800" },

  historyActions: { alignItems: "center", flexDirection: "row", gap: 10 },
  exportHistoryButton: { alignItems: "center", flexDirection: "row", gap: 3, padding: 4 },
  exportHistoryText: { color: colors.primary, fontSize: 11, fontWeight: "700" },
  clearHistoryButton: { padding: 4 },
  clearHistoryText: { color: colors.error, fontSize: 11, fontWeight: "700" },
  historyRow: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 11, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", marginBottom: 6, paddingHorizontal: 12, paddingVertical: 10 },
  historyExpressionWrap: { alignItems: "center", flex: 1, flexDirection: "row", marginRight: 10 },
  historyAutoSymbol: { color: colors.primary, fontFamily: mono, fontSize: 11, fontWeight: "800", marginRight: 7 },
  historyExpression: { color: colors.foreground, flex: 1, fontFamily: mono, fontSize: 12 },
  historyResult: { color: colors.primary, fontFamily: mono, fontSize: 12, fontWeight: "700", maxWidth: "45%" },

  modalBackdrop: { backgroundColor: colors.overlay, flex: 1, justifyContent: "flex-end" },
  // paddingBottom は呼び出し側（sheetStyle）が safe area の下端を足して上書きする。
  // maxHeight の "86%" は SHEET_MAX_HEIGHT_RATIO と同じ値にすること（キーボードが出ている間は
  // sheetStyle がその比から実測のキーボード高さを引いた数値で上書きする）。
  compactSheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "86%", paddingBottom: SHEET_PADDING_BOTTOM, paddingHorizontal: 18, paddingTop: 12 },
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

  onboardingSheet: { backgroundColor: colors.surface, borderRadius: 22, padding: 22, width: "100%" },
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

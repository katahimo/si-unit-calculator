import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Localization from "expo-localization";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { AppLanguage, isAppLanguage, LANGUAGE_META, resolveDeviceLanguage } from "@/lib/i18n";
import { UNIT_GROUP_NAMES } from "@/lib/unit-group-names";
import { resolveDefaultMeasuringStandard, resolveDefaultUnitSystem } from "@/lib/locale-defaults";
import { DEFAULT_EXPRESSION_TEXT_SIZE, type ExpressionTextSize, parseStoredExpressionTextSize } from "@/lib/expression-text-size";
import { DEFAULT_RESULT_DIGITS, parseStoredResultDigits } from "@/lib/result-digits";
import { isMeasuringStandard, MeasuringStandard, setMeasuringStandard as applyMeasuringStandard, UnitSystem } from "@/lib/units";

// AppLanguage の唯一の定義は lib/i18n.ts。既存のimport元（他ファイルが
// "@/lib/global-settings" から AppLanguage をimportしている）を壊さないよう、ここではre-exportする。
export type { AppLanguage };

type GlobalSettings = {
  language: AppLanguage;
  locale: string;
  /**
   * 端末の通貨コード（例 "JPY"）。取得できないときは null。
   * 金額の既定値は言語ではなく地域で決まる（ドイツ語話者がスイスにいればCHF）ため、
   * language ではなくこちらを使う。
   */
  currencyCode: string | null;
  /**
   * 端末の地域コード（例 "JP"）。取得できないときは null。
   * Webでは currencyCode が常に null で返る（expo-localizationのweb実装の制約）ので、
   * 金額の既定値を地域で決めるにはこちらが必要になる。
   */
  regionCode: string | null;
  unitSystem: UnitSystem;
  measuringStandard: MeasuringStandard;
  /**
   * 結果に出す有効数字の上限（既定 `DEFAULT_RESULT_DIGITS`）。
   * **有効数字の推定（lib/significant-figures.ts）とは別物**で、こちらは「桁が読めなかった
   * ときでも画面に10桁並べない」ための表示上の切り詰め。式から桁が読めるときは有効数字の
   * 丸めが先に効くので、ここで止まるのは `3.677493750` のような生値だけ。
   */
  resultDigits: number;
  expressionTextSize: ExpressionTextSize;
  isReady: boolean;
  hasSeenOnboarding: boolean;
  setLanguage: (language: AppLanguage) => Promise<void>;
  setUnitSystem: (system: UnitSystem) => Promise<void>;
  setMeasuringStandard: (standard: MeasuringStandard) => Promise<void>;
  setResultDigits: (digits: number) => Promise<void>;
  setExpressionTextSize: (size: ExpressionTextSize) => Promise<void>;
  completeOnboarding: () => Promise<void>;
  t: (key: TranslationKey) => string;
  unitGroupLabel: (groupId: string) => string;
};

type TranslationKey = keyof typeof EN_COPY;

const LANGUAGE_KEY = "si-unit-calculator.language.v1";
const UNIT_SYSTEM_KEY = "si-unit-calculator.unit-system.v1";
const ONBOARDING_SEEN_KEY = "si-unit-calculator.onboarding-seen.v1";
const MEASURING_STANDARD_KEY = "si-unit-calculator.measuring-standard.v1";
const RESULT_DIGITS_KEY = "si-unit-calculator.result-digits.v1";
const EXPRESSION_TEXT_SIZE_KEY = "si-unit-calculator.expression-text-size.v1";

// 選択肢・既定値・保存値の読み戻しは lib/result-digits.ts（Reactに依存しない純データ）にある。
// 画面（app/(tabs)/settings.tsx）が今までどおりここから引けるよう再exportしておく。
export { DEFAULT_RESULT_DIGITS, RESULT_DIGITS_OPTIONS } from "@/lib/result-digits";

// 英語のキー集合を正にして、他の言語は同じキーが全部揃っていないと型エラーにする。
// COPY 全体を satisfies Record<AppLanguage, Record<string, string>> とするとキー漏れをその場で検出できず、
// t() の定義行で「どの言語の何のキーが足りないのか分からないエラー」になってしまう。
const EN_COPY = {
  calculator: "UnitCalc",
  calculatorSubtitle: "Calculate in SI. Display in compatible units.",
  // タブラベル。「計算ノート」だとタブ幅に収まらないため、components/notebooks/notebook-history-sheet.tsx の
  // 電卓タブの表示名 = アプリ名。**固有名詞なので全言語で "UnitCalc" のまま翻訳しない**
  // （以前は言語ごとに「単位付き電卓」「Einheitenrechner」等へ訳していたが、ストアの
  // タイトルが UnitCalc になったのでアプリ内と食い違っていた）。ストアのタイトルに付く
  // 副題（"UnitCalc - 電験・電工の単位計算" など）は言語ごとに違うので docs/store-listing-copy.md 側で持つ。
  // notebooksButton（ノート履歴シートの呼び出しボタン）と同じ短い語に揃える。
  notebook: "Notebooks",
  constants: "Library",
  pro: "Pro",
  examples: "Start with examples",
  examplesHint: "Choose an example to load the expression, display unit, and result.",
  expression: "Expression",
  expressionHint: "Supports ×, ÷, parentheses, constants, and advanced math",
  result: "Result",
  displayUnit: "Display unit",
  compatibleOnly: "Only units with the same dimension are shown.",
  enterUnit: "Enter a unit",
  enterUnitHint: "Choose a category, then tap a unit to add it to the expression.",
  settings: "Preferences",
  language: "App language",
  units: "Preferred unit system",
  systemMetric: "Metric",
  systemUS: "US customary",
  systemUK: "Imperial / UK",
  systemHint: "Your preference prioritizes familiar units without changing SI calculation accuracy.",
  theme: "Appearance",
  // 折りたたみが閉じた行の右端に出す短縮形。themeSystem/standardUS/standardJISは展開した
  // ラジオの選択肢として読ませる説明文（例「日本のJIS規格（カップ = 200mL）」）なので、
  // 行の値の位置に置くと狭い端末幅で肝心の数値ごと切れて読めなくなる。
  themeSystemShort: "System",
  themeSystem: "System",
  themeLight: "Light",
  themeDark: "Dark",
  themeHint: "Choose Light or Dark to override your device setting, or follow System.",
  adsTitle: "Ads",
  adsHint: "The free version shows a small banner ad. Upgrade to Pro to remove it.",
  adsFreeActive: "Ads are hidden.",
  adsUpgrade: "See Pro plans",
  region: "Region",
  // ポリシー本文は英語のみで用意している（法的文書の誤訳リスクを避けるため）。
  // このラベルだけは他のUI文言と同じくアプリの言語に従う。
  privacyPolicy: "Privacy Policy",
  saved: "Saved",
  measuringStandard: "Cup & spoon standard",
  measuringStandardHint: "Sets the actual size used for cup, tbsp, and tsp everywhere in the app.",
  resultDigits: "Digits shown",
  resultDigitsHint: "Caps how many significant digits a result may show. Significant-figure rounding still applies when it can be read from the expression; this only stops long raw values like 3.677493750. When a result is cut short, the untrimmed value is shown underneath it. Pick “No limit” for numbers that need more than 10 digits — raw floating-point values such as 0.30000000000000004 will then show in full.",
  resultDigitsOption: "{count} digits",
  resultDigitsUnlimited: "No limit",
  expressionTextSize: "Expression text size",
  expressionTextSizeHint: "Size of expressions and answers in the calculator, and of expressions in notebooks.",
  expressionTextSizeStandard: "Standard",
  expressionTextSizeLarge: "Large",
  expressionTextSizeExtraLarge: "Extra large",
  standardUSShort: "US",
  standardJISShort: "JIS",
  standardUS: "US customary (cup ≈ 236.6 mL)",
  standardJIS: "Japanese JIS (cup = 200 mL)",
  standardMetricShort: "Metric",
  standardMetric: "Metric (cup = 250 mL, tbsp = 15 mL)",
  standardAUShort: "AU",
  standardAU: "Australian (cup = 250 mL, tbsp = 20 mL)",
  customUnits: "Custom units",
  customUnitsHint: "Define your own unit as a multiple (0.303m) or as a formula in x ((x-32)*5/9*K + 273.15*K). Symbols already used by built-in units are not accepted.",
  customUnitSymbolPlaceholder: "Symbol",
  customUnitDefinitionPlaceholder: "Definition",
  customUnitAdd: "Add",
  customUnitDelete: "Delete",
  customUnitEmpty: "No custom units yet.",
  // 折りたたみが閉じている行の右端に出す件数表示（設定画面のSettingsSectionのvalue prop）。
  customUnitCount: "{count} custom units",
  customUnitSaveFailed: "Could not save the custom unit on this device.",
  resetPresetsTitle: "Reset preset notebooks",
  resetPresetsHint: "Restore all built-in notebooks to their original values, discarding any edits you made to them. Notebooks you created yourself are not affected.",
  resetPresetsButton: "Reset presets",
  resetPresetsConfirmMessage: "This restores all built-in (preset) notebooks to their original defaults, discarding any edits you made to them. Notebooks you created yourself are kept and are not affected. This cannot be undone.",
  resetPresetsDone: "Preset notebooks have been reset.",
  cancel: "Cancel",
  // バックアップ／復元カード（app/(tabs)/constants.tsxから移設）。端末全体が対象で稀にしか使わない
  // 破壊的操作なので、プリセットのリセットと同じくこの設定画面に集約する。設定画面では折りたたみ
  // カードの見出しとしても使うので、単独で読んでも意味が通る文言にする。
  backupSectionTitle: "Backup & restore",
  backupNotebooksTitle: "Notebooks",
  // 書き出されるのは自作ノート＋プリセットへの編集内容だけで、プリセット本体は含まれない
  // （lib/notebooks-backup.ts の createNotebooksBackup を参照）。「すべて書き出す」は実態と
  // 違うので、キー名・文言ともに「自分のノート」に揃える。
  backupNotebooksExportOwn: "Export your notebooks",
  backupNotebooksExportOwnHint: "Exports the notebooks you created yourself, plus any edits you made to preset notebooks. Preset notebooks themselves are not included.",
  backupNotebooksExportAllPresets: "Export with all presets (Pro)",
  backupNotebooksExportAllPresetsHint: "Includes every preset notebook as JSON so you can edit many values at once and import the file back. Only what you changed is applied; untouched notebooks keep receiving app updates and regional defaults.",
  backupNotebooksMerge: "Merge and replace matches",
  backupNotebooksReplace: "Replace all notebooks",
  backupNotebooksExportDone: "Notebooks backup exported.",
  backupNotebooksImportDone: "{count} notebooks imported.",
  backupNotebooksReplaceConfirm: "Replace all your notebooks with the ones in this file? Preset notebooks are kept. This cannot be undone.",
  backupPresetOverrideTitle: "Preset notebook edits",
  backupPresetOverrideWarning: "This backup includes edits to {count} preset notebooks. Importing will overwrite what's currently on this device.",
  backupImportContinue: "Import",
  backupPresetOverridesApplied: "{count} preset notebook edits applied.",
  // 自作単位（customUnits）の警告・通知。計算ノート・グローバル定数どちらのバックアップにも
  // customUnitsが含まれうるので、上のbackupPresetOverride系と同じ文面をどちらの取り込みからも
  // 共有で使う（訳語はdocs/i18n-glossary.mdのcustomUnitsキーに揃える）。
  backupCustomUnitOverrideTitle: "Custom unit edits",
  backupCustomUnitOverrideWarning: "This backup includes {count} custom units that differ from what's on this device. Importing will overwrite them.",
  backupCustomUnitsImported: "{count} custom units imported.",
  backupHistoryTitle: "Calculation history", backupHistoryHint: "Exports the lines on the calculator as CSV: date, expression, result, and unit (Pro).", backupHistoryExport: "Export CSV", backupHistoryDone: "CSV exported.", backupHistoryEmpty: "There are no calculations yet.",
  backupConstantsTitle: "Global constants",
  backupConstantsExport: "Export",
  backupConstantsMerge: "Merge and replace matches",
  backupConstantsReplace: "Replace all constants",
  backupConstantsClearAll: "Clear all",
  backupConstantsRestore: "Restore",
  backupConstantsExportDone: "Constants backup exported.",
  backupConstantsImportDone: "{count} constants imported.",
  backupConstantsClearConfirm: "Clear all saved constants? You can restore the latest cleared set.",
  backupConstantsCleared: "Constants cleared. You can restore them from this device.",
  backupConstantsRestored: "Cleared constants restored.",
  backupConstantsReplaceConfirm: "Replace all saved constants with the ones in this file? This cannot be undone.",
  backupGenericError: "Something went wrong. Please try again.",
  // Web限定の隠しスイッチ（?pro=preview）でPro表示を有効にしたときのバナー。lib/pro-preview.ts /
  // lib/revenuecat-provider.tsx を参照。実購入と混同されないよう、Proカードの近くに常時出す。
  proPreviewActive: "Pro preview is on — this is not a real purchase.",
} as const;

const COPY: Record<AppLanguage, Record<TranslationKey, string>> = {
  en: EN_COPY,
  ja: {
    calculator: "UnitCalc",
    calculatorSubtitle: "SIで計算し、互換性のある単位で表示します。",
    notebook: "ノート",
    constants: "ライブラリ",
    pro: "Pro",
    examples: "サンプルから始める",
    examplesHint: "例を選ぶと、式・表示単位・結果をまとめて設定します。",
    expression: "式",
    expressionHint: "×・÷・括弧・定数・上級関数に対応",
    result: "結果",
    displayUnit: "表示単位",
    compatibleOnly: "計算結果と同じ次元の単位のみ表示します。",
    enterUnit: "単位を式に入力",
    enterUnitHint: "次元を選択してから、使いたい単位をタップします。",
    settings: "設定",
    language: "アプリの言語",
    units: "優先する単位系",
    systemMetric: "メートル法",
    systemUS: "米国慣用単位",
    systemUK: "英・帝国単位",
    systemHint: "SIによる正確な計算は維持したまま、慣用的な単位を先に表示します。",
    theme: "外観",
    themeSystemShort: "自動",
    themeSystem: "端末設定に従う",
    themeLight: "ライト",
    themeDark: "ダーク",
    themeHint: "ライト・ダークを選ぶと端末設定に関わらず固定できます。",
    adsTitle: "広告",
    adsHint: "フリー版には小さなバナー広告が表示されます。Proへのアップグレードで非表示にできます。",
    adsFreeActive: "広告は非表示になっています。",
    adsUpgrade: "Proプランを見る",
    region: "地域",
    privacyPolicy: "プライバシーポリシー",
    saved: "保存済み",
    measuringStandard: "カップ・大さじ・小さじの規格",
    measuringStandardHint: "アプリ内すべてのカップ・大さじ・小さじの実際の量をまとめて切り替えます。",
    resultDigits: "表示する桁数",
    resultDigitsHint: "結果に出す有効数字の上限です。式から桁が読めるときは有効数字の丸めがそのまま効き、ここで止まるのは `3.677493750` のような長い生値だけです。切り詰めたときは、切り詰めていない値をその下に小さく添えます。10桁を超える数を扱うときは「丸めなし」を選んでください（倍精度の素の値がそのまま出るので `0.1 + 0.2` は `0.30000000000000004` になります）。",
    resultDigitsOption: "{count}桁",
    resultDigitsUnlimited: "丸めなし",
    expressionTextSize: "式の文字サイズ",
    expressionTextSizeHint: "電卓の式と答え、計算ノートの式の文字の大きさです。",
    expressionTextSizeStandard: "標準",
    expressionTextSizeLarge: "大",
    expressionTextSizeExtraLarge: "特大",
    standardUSShort: "米国",
    standardJISShort: "JIS",
    standardUS: "米国基準（カップ ≈ 236.6mL）",
    standardJIS: "日本のJIS規格（カップ = 200mL）",
    standardMetricShort: "メートル法",
    standardMetric: "メートル法（カップ = 250mL、大さじ = 15mL）",
    standardAUShort: "豪州",
    standardAU: "豪州基準（カップ = 250mL、大さじ = 20mL）",
    customUnits: "自作の単位",
    customUnitsHint: "倍率（0.303m）か、x を使った式（(x-32)*5/9*K + 273.15*K）で自分の単位を定義できます。既存の単位と同じ記号は登録できません。",
    customUnitSymbolPlaceholder: "記号",
    customUnitDefinitionPlaceholder: "定義",
    customUnitAdd: "追加",
    customUnitDelete: "削除",
    customUnitEmpty: "まだ自作の単位はありません。",
    customUnitCount: "自作の単位 {count}件",
    customUnitSaveFailed: "この端末に自作の単位を保存できませんでした。",
    resetPresetsTitle: "プリセットの計算ノートを初期状態に戻す",
    resetPresetsHint: "組み込みの計算ノートをすべて元の値に戻し、加えた編集を破棄します。自分で作成した計算ノートには影響しません。",
    resetPresetsButton: "プリセットをリセット",
    resetPresetsConfirmMessage: "組み込み（プリセット）の計算ノートをすべて元の初期値に戻し、加えた編集を破棄します。自分で作成した計算ノートは残り、影響を受けません。この操作は元に戻せません。",
    resetPresetsDone: "プリセットの計算ノートをリセットしました。",
    cancel: "キャンセル",
    backupSectionTitle: "バックアップと復元",
    backupNotebooksTitle: "計算ノート",
    backupNotebooksExportOwn: "自分のノートを書き出す",
    backupNotebooksExportOwnHint: "自分で作成した計算ノートと、プリセットに加えた編集内容を書き出します。プリセット本体は含まれません。",
    backupNotebooksExportAllPresets: "プリセットも全件書き出す（Pro）",
    backupNotebooksExportAllPresetsHint: "プリセットの計算ノートを全件JSONに含めます。まとめて編集して取り込み直せます。取り込みでは変更した箇所だけが反映され、触っていないノートには今後もアプリの更新と地域別の既定値が届きます。",
    backupNotebooksMerge: "追加・同名は置換",
    backupNotebooksReplace: "すべての計算ノートを置換",
    backupNotebooksExportDone: "計算ノートのバックアップを書き出しました。",
    backupNotebooksImportDone: "{count}件の計算ノートを読み込みました。",
    backupNotebooksReplaceConfirm: "自分の計算ノートをすべて、このファイルの内容へ置き換えますか？プリセットは残ります。元に戻せません。",
    backupPresetOverrideTitle: "プリセットの計算ノートの編集",
    backupPresetOverrideWarning: "このバックアップにはプリセット計算ノート{count}件の編集が含まれます。取り込むと、いま端末にあるその内容が上書きされます。",
    backupImportContinue: "取り込む",
    backupPresetOverridesApplied: "プリセット計算ノートの編集を{count}件反映しました。",
    backupCustomUnitOverrideTitle: "自作の単位の編集",
    backupCustomUnitOverrideWarning: "このバックアップには、いま端末にあるものと定義が異なる自作の単位が{count}件含まれます。取り込むと上書きされます。",
    backupCustomUnitsImported: "自作の単位を{count}件読み込みました。",
    backupHistoryTitle: "計算履歴", backupHistoryHint: "電卓の行を、日時・式・結果・単位の CSV で書き出します（Pro）。", backupHistoryExport: "CSVで書き出す", backupHistoryDone: "CSVを書き出しました。", backupHistoryEmpty: "まだ計算がありません。",
    backupConstantsTitle: "グローバル定数",
    backupConstantsExport: "書き出す",
    backupConstantsMerge: "追加・同名は置換",
    backupConstantsReplace: "すべての定数を置換",
    backupConstantsClearAll: "すべて消去",
    backupConstantsRestore: "復活",
    backupConstantsExportDone: "定数バックアップを書き出しました。",
    backupConstantsImportDone: "{count}件の定数を読み込みました。",
    backupConstantsClearConfirm: "保存済みの定数をすべて消去しますか？直前に消去した一覧は復活できます。",
    backupConstantsCleared: "定数を消去しました。この端末上で復活できます。",
    backupConstantsRestored: "消去した定数を復活しました。",
    backupConstantsReplaceConfirm: "保存済みの定数をすべて、このファイルの内容へ置き換えますか？元に戻せません。",
    backupGenericError: "エラーが発生しました。もう一度お試しください。",
    proPreviewActive: "Proプレビューが有効です — 実際の購入ではありません。",
  },
  es: {
    calculator: "UnitCalc",
    calculatorSubtitle: "Calcula en unidades del SI. Se muestra en unidades compatibles.",
    notebook: "Cuadernos",
    constants: "Biblioteca",
    pro: "Pro",
    examples: "Empezar con ejemplos",
    examplesHint: "Elige un ejemplo para cargar la expresión, la unidad de visualización y el resultado.",
    expression: "Expresión",
    expressionHint: "Admite ×, ÷, paréntesis, constantes y funciones matemáticas avanzadas",
    result: "Resultado",
    displayUnit: "Unidad de visualización",
    compatibleOnly: "Solo se muestran unidades con la misma dimensión.",
    enterUnit: "Introducir una unidad",
    enterUnitHint: "Elige una categoría y luego toca una unidad para añadirla a la expresión.",
    settings: "Preferencias",
    language: "Idioma de la app",
    units: "Sistema de unidades preferido",
    systemMetric: "Métrico",
    systemUS: "Habitual de EE. UU.",
    systemUK: "Imperial / Reino Unido",
    systemHint: "Tu preferencia prioriza unidades familiares sin afectar la precisión de los cálculos en el SI.",
    theme: "Apariencia",
    themeSystemShort: "Sistema",
    themeSystem: "Sistema",
    themeLight: "Claro",
    themeDark: "Oscuro",
    themeHint: "Elige Claro u Oscuro para anular el ajuste de tu dispositivo, o sigue el del sistema.",
    adsTitle: "Anuncios",
    adsHint: "La versión gratuita muestra un pequeño anuncio en banner. Actualiza a Pro para quitarlo.",
    adsFreeActive: "Los anuncios están ocultos.",
    adsUpgrade: "Ver planes Pro",
    region: "Región",
    privacyPolicy: "Política de privacidad",
    saved: "Guardado",
    measuringStandard: "Estándar de taza y cuchara",
    measuringStandardHint: "Define el tamaño real que se usa para taza, cucharada y cucharadita en toda la app.",
    resultDigits: "Dígitos mostrados",
    resultDigitsHint: "Limita cuántas cifras significativas puede mostrar un resultado. El redondeo por cifras significativas sigue aplicándose cuando se puede leer de la expresión; esto solo corta valores largos como 3,677493750. Cuando un resultado se corta, debajo aparece el valor sin cortar. Elige «Sin límite» para números de más de 10 cifras: entonces se muestran los valores brutos en coma flotante, como 0,30000000000000004.",
    resultDigitsOption: "{count} dígitos",
    resultDigitsUnlimited: "Sin límite",
    expressionTextSize: "Tamaño del texto de las expresiones",
    expressionTextSizeHint: "Tamaño de las expresiones y los resultados en la calculadora, y de las expresiones en los cuadernos.",
    expressionTextSizeStandard: "Estándar",
    expressionTextSizeLarge: "Grande",
    expressionTextSizeExtraLarge: "Muy grande",
    standardUSShort: "EE. UU.",
    standardJISShort: "JIS",
    standardUS: "Habitual de EE. UU. (taza ≈ 236,6 mL)",
    standardJIS: "Norma JIS de Japón (taza = 200 mL)",
    standardMetricShort: "Métrico",
    standardMetric: "Métrico (taza = 250 mL, cucharada = 15 mL)",
    standardAUShort: "Australia",
    standardAU: "Australiano (taza = 250 mL, cucharada = 20 mL)",
    customUnits: "Unidades personalizadas",
    customUnitsHint: "Define tu propia unidad como múltiplo (0.303m) o como fórmula en x ((x-32)*5/9*K + 273.15*K). No se aceptan símbolos que ya usen las unidades integradas.",
    customUnitSymbolPlaceholder: "Símbolo",
    customUnitDefinitionPlaceholder: "Definición",
    customUnitAdd: "Añadir",
    customUnitDelete: "Eliminar",
    customUnitEmpty: "Aún no hay unidades personalizadas.",
    customUnitCount: "{count} unidades personalizadas",
    customUnitSaveFailed: "No se pudo guardar la unidad personalizada en este dispositivo.",
    resetPresetsTitle: "Restablecer cuadernos preestablecidos",
    resetPresetsHint: "Restaura todos los cuadernos integrados a sus valores originales, descartando cualquier edición que hayas hecho en ellos. No afecta a los cuadernos que creaste tú mismo.",
    resetPresetsButton: "Restablecer preestablecidos",
    resetPresetsConfirmMessage: "Esto restaura todos los cuadernos integrados (preestablecidos) a sus valores originales, descartando cualquier edición que hayas hecho en ellos. Los cuadernos que creaste tú mismo se conservan y no se ven afectados. Esta acción no se puede deshacer.",
    resetPresetsDone: "Se restablecieron los cuadernos preestablecidos.",
    cancel: "Cancelar",
    backupSectionTitle: "Copia de seguridad y restauración",
    backupNotebooksTitle: "Cuadernos",
    backupNotebooksExportOwn: "Exportar tus cuadernos",
    backupNotebooksExportOwnHint: "Exporta los cuadernos que creaste tú mismo, además de las ediciones que hiciste en los cuadernos preestablecidos. Los cuadernos preestablecidos en sí no se incluyen.",
    backupNotebooksExportAllPresets: "Exportar con todos los preestablecidos (Pro)",
    backupNotebooksExportAllPresetsHint: "Incluye todos los cuadernos preestablecidos en JSON para editar muchos valores a la vez y volver a importar el archivo. Solo se aplica lo que cambiaste; los cuadernos sin tocar siguen recibiendo las actualizaciones de la app y los valores regionales.",
    backupNotebooksMerge: "Combinar y reemplazar coincidencias",
    backupNotebooksReplace: "Reemplazar todos los cuadernos",
    backupNotebooksExportDone: "Se exportó la copia de seguridad de los cuadernos.",
    backupNotebooksImportDone: "Se importaron {count} cuadernos.",
    backupNotebooksReplaceConfirm: "¿Reemplazar todos tus cuadernos por los de este archivo? Los cuadernos preestablecidos se conservan. Esta acción no se puede deshacer.",
    backupPresetOverrideTitle: "Ediciones de cuadernos preestablecidos",
    backupPresetOverrideWarning: "Esta copia de seguridad incluye ediciones de {count} cuadernos preestablecidos. Al importar, se sobrescribirá el contenido que hay ahora en este dispositivo.",
    backupImportContinue: "Importar",
    backupPresetOverridesApplied: "Se aplicaron {count} ediciones de cuadernos preestablecidos.",
    backupCustomUnitOverrideTitle: "Ediciones de unidades personalizadas",
    backupCustomUnitOverrideWarning: "Esta copia de seguridad incluye {count} unidades personalizadas que difieren de las que hay en este dispositivo. Al importar, se sobrescribirán.",
    backupCustomUnitsImported: "Se importaron {count} unidades personalizadas.",
    backupHistoryTitle: "Historial de cálculos", backupHistoryHint: "Exporta las líneas de la calculadora como CSV: fecha, expresión, resultado y unidad (Pro).", backupHistoryExport: "Exportar CSV", backupHistoryDone: "CSV exportado.", backupHistoryEmpty: "Todavía no hay cálculos.",
    backupConstantsTitle: "Constantes globales",
    backupConstantsExport: "Exportar",
    backupConstantsMerge: "Combinar y reemplazar coincidencias",
    backupConstantsReplace: "Reemplazar todas las constantes",
    backupConstantsClearAll: "Borrar todo",
    backupConstantsRestore: "Restaurar",
    backupConstantsExportDone: "Se exportó la copia de seguridad de las constantes.",
    backupConstantsImportDone: "Se importaron {count} constantes.",
    backupConstantsClearConfirm: "¿Borrar todas las constantes guardadas? Podrás restaurar el último conjunto borrado.",
    backupConstantsCleared: "Constantes borradas. Puedes restaurarlas desde este dispositivo.",
    backupConstantsRestored: "Se restauraron las constantes borradas.",
    backupConstantsReplaceConfirm: "¿Reemplazar todas las constantes guardadas por las de este archivo? Esta acción no se puede deshacer.",
    backupGenericError: "Ocurrió un error. Inténtalo de nuevo.",
    proPreviewActive: "El modo de vista previa de Pro está activado: no es una compra real.",
  },
  "pt-BR": {
    calculator: "UnitCalc",
    calculatorSubtitle: "Calcula no SI. Exibe em unidades compatíveis.",
    notebook: "Cadernos",
    constants: "Biblioteca",
    pro: "Pro",
    examples: "Comece com exemplos",
    examplesHint: "Escolha um exemplo para carregar a expressão, a unidade de exibição e o resultado.",
    expression: "Expressão",
    expressionHint: "Compatível com ×, ÷, parênteses, constantes e funções matemáticas avançadas",
    result: "Resultado",
    displayUnit: "Unidade de exibição",
    compatibleOnly: "Somente unidades com a mesma dimensão são exibidas.",
    enterUnit: "Inserir uma unidade",
    enterUnitHint: "Escolha uma categoria e depois toque em uma unidade para adicioná-la à expressão.",
    settings: "Preferências",
    language: "Idioma do app",
    units: "Sistema de unidades preferido",
    systemMetric: "Métrico",
    systemUS: "Costumeiro dos EUA",
    systemUK: "Imperial / Reino Unido",
    systemHint: "Sua preferência prioriza unidades familiares sem alterar a precisão dos cálculos no SI.",
    theme: "Aparência",
    themeSystemShort: "Sistema",
    themeSystem: "Sistema",
    themeLight: "Claro",
    themeDark: "Escuro",
    themeHint: "Escolha Claro ou Escuro para substituir a configuração do dispositivo, ou siga o Sistema.",
    adsTitle: "Anúncios",
    adsHint: "A versão gratuita exibe um pequeno banner de anúncio. Faça upgrade para o Pro para removê-lo.",
    adsFreeActive: "Os anúncios estão ocultos.",
    adsUpgrade: "Ver planos Pro",
    region: "Região",
    privacyPolicy: "Política de privacidade",
    saved: "Salvo",
    measuringStandard: "Padrão de xícara e colher",
    measuringStandardHint: "Define o tamanho real usado para xícara, colher de sopa e colher de chá em todo o app.",
    resultDigits: "Dígitos exibidos",
    resultDigitsHint: "Limita quantos algarismos significativos um resultado pode exibir. O arredondamento por algarismos significativos continua valendo quando pode ser lido da expressão; isto só corta valores longos como 3,677493750. Quando um resultado é cortado, o valor sem corte aparece logo abaixo. Escolha «Sem limite» para números com mais de 10 algarismos: aí os valores brutos de ponto flutuante aparecem por inteiro, como 0,30000000000000004.",
    resultDigitsOption: "{count} dígitos",
    resultDigitsUnlimited: "Sem limite",
    expressionTextSize: "Tamanho do texto das expressões",
    expressionTextSizeHint: "Tamanho das expressões e dos resultados na calculadora, e das expressões nos cadernos.",
    expressionTextSizeStandard: "Padrão",
    expressionTextSizeLarge: "Grande",
    expressionTextSizeExtraLarge: "Muito grande",
    standardUSShort: "EUA",
    standardJISShort: "JIS",
    standardUS: "Padrão dos EUA (xícara ≈ 236,6 mL)",
    standardJIS: "Norma JIS do Japão (xícara = 200 mL)",
    standardMetricShort: "Métrico",
    standardMetric: "Métrico (xícara = 250 mL, colher de sopa = 15 mL)",
    standardAUShort: "Austrália",
    standardAU: "Australiano (xícara = 250 mL, colher de sopa = 20 mL)",
    customUnits: "Unidades personalizadas",
    customUnitsHint: "Defina sua própria unidade como múltiplo (0.303m) ou como fórmula em x ((x-32)*5/9*K + 273.15*K). Símbolos já usados por unidades integradas não são aceitos.",
    customUnitSymbolPlaceholder: "Símbolo",
    customUnitDefinitionPlaceholder: "Definição",
    customUnitAdd: "Adicionar",
    customUnitDelete: "Excluir",
    customUnitEmpty: "Ainda não há unidades personalizadas.",
    customUnitCount: "{count} unidades personalizadas",
    customUnitSaveFailed: "Não foi possível salvar a unidade personalizada neste dispositivo.",
    resetPresetsTitle: "Redefinir cadernos predefinidos",
    resetPresetsHint: "Restaura todos os cadernos embutidos aos valores originais, descartando qualquer edição feita neles. Os cadernos que você mesmo criou não são afetados.",
    resetPresetsButton: "Redefinir predefinidos",
    resetPresetsConfirmMessage: "Isso restaura todos os cadernos embutidos (predefinidos) aos valores originais, descartando qualquer edição feita neles. Os cadernos que você mesmo criou são mantidos e não são afetados. Isso não pode ser desfeito.",
    resetPresetsDone: "Os cadernos predefinidos foram redefinidos.",
    cancel: "Cancelar",
    backupSectionTitle: "Backup e restauração",
    backupNotebooksTitle: "Cadernos",
    backupNotebooksExportOwn: "Exportar seus cadernos",
    backupNotebooksExportOwnHint: "Exporta os cadernos que você mesmo criou, além das edições feitas em cadernos predefinidos. Os cadernos predefinidos em si não são incluídos.",
    backupNotebooksExportAllPresets: "Exportar com todos os predefinidos (Pro)",
    backupNotebooksExportAllPresetsHint: "Inclui todos os cadernos predefinidos em JSON para editar muitos valores de uma vez e importar o arquivo de volta. Só o que você alterou é aplicado; os cadernos não alterados continuam recebendo as atualizações do app e os valores regionais.",
    backupNotebooksMerge: "Mesclar e substituir coincidências",
    backupNotebooksReplace: "Substituir todos os cadernos",
    backupNotebooksExportDone: "Backup dos cadernos exportado.",
    backupNotebooksImportDone: "{count} cadernos importados.",
    backupNotebooksReplaceConfirm: "Substituir todos os seus cadernos pelos deste arquivo? Os cadernos predefinidos são mantidos. Isso não pode ser desfeito.",
    backupPresetOverrideTitle: "Edições de cadernos predefinidos",
    backupPresetOverrideWarning: "Este backup inclui edições em {count} cadernos predefinidos. A importação substituirá o conteúdo atual deste aparelho.",
    backupImportContinue: "Importar",
    backupPresetOverridesApplied: "{count} edições de cadernos predefinidos aplicadas.",
    backupCustomUnitOverrideTitle: "Edições de unidades personalizadas",
    backupCustomUnitOverrideWarning: "Este backup inclui {count} unidades personalizadas que diferem das existentes neste aparelho. A importação as substituirá.",
    backupCustomUnitsImported: "{count} unidades personalizadas importadas.",
    backupHistoryTitle: "Histórico de cálculos", backupHistoryHint: "Exporta as linhas da calculadora como CSV: data, expressão, resultado e unidade (Pro).", backupHistoryExport: "Exportar CSV", backupHistoryDone: "CSV exportado.", backupHistoryEmpty: "Ainda não há cálculos.",
    backupConstantsTitle: "Constantes globais",
    backupConstantsExport: "Exportar",
    backupConstantsMerge: "Mesclar e substituir coincidências",
    backupConstantsReplace: "Substituir todas as constantes",
    backupConstantsClearAll: "Limpar tudo",
    backupConstantsRestore: "Restaurar",
    backupConstantsExportDone: "Backup das constantes exportado.",
    backupConstantsImportDone: "{count} constantes importadas.",
    backupConstantsClearConfirm: "Limpar todas as constantes salvas? Você pode restaurar o último conjunto limpo.",
    backupConstantsCleared: "Constantes limpas. Você pode restaurá-las neste dispositivo.",
    backupConstantsRestored: "Constantes limpas restauradas.",
    backupConstantsReplaceConfirm: "Substituir todas as constantes salvas pelas deste arquivo? Isso não pode ser desfeito.",
    backupGenericError: "Ocorreu um erro. Tente novamente.",
    proPreviewActive: "O modo de prévia do Pro está ativado — não é uma compra real.",
  },
  de: {
    calculator: "UnitCalc",
    calculatorSubtitle: "Berechnung im SI-System. Anzeige in kompatiblen Einheiten.",
    notebook: "Rechenhefte",
    constants: "Bibliothek",
    pro: "Pro",
    examples: "Mit Beispielen starten",
    examplesHint: "Wähle ein Beispiel, um Ausdruck, Anzeigeeinheit und Ergebnis zu laden.",
    expression: "Ausdruck",
    expressionHint: "Unterstützt ×, ÷, Klammern, Konstanten und höhere Mathematik",
    result: "Ergebnis",
    displayUnit: "Anzeigeeinheit",
    compatibleOnly: "Es werden nur Einheiten mit derselben Dimension angezeigt.",
    enterUnit: "Einheit eingeben",
    enterUnitHint: "Wähle eine Kategorie und tippe dann auf eine Einheit, um sie dem Ausdruck hinzuzufügen.",
    settings: "Einstellungen",
    language: "App-Sprache",
    units: "Bevorzugtes Einheitensystem",
    systemMetric: "Metrisch",
    systemUS: "US-üblich",
    systemUK: "Imperial / UK",
    systemHint: "Deine Einstellung bevorzugt vertraute Einheiten, ohne die Genauigkeit der SI-Berechnung zu ändern.",
    theme: "Erscheinungsbild",
    themeSystemShort: "System",
    themeSystem: "System",
    themeLight: "Hell",
    themeDark: "Dunkel",
    themeHint: "Wähle Hell oder Dunkel, um die Geräteeinstellung zu überschreiben, oder folge dem System.",
    adsTitle: "Werbung",
    adsHint: "Die kostenlose Version zeigt ein kleines Werbebanner. Upgrade auf Pro, um es zu entfernen.",
    adsFreeActive: "Werbung ist ausgeblendet.",
    adsUpgrade: "Pro-Pläne ansehen",
    region: "Region",
    privacyPolicy: "Datenschutzerklärung",
    saved: "Gespeichert",
    measuringStandard: "Tassen- und Löffelstandard",
    measuringStandardHint: "Legt die tatsächliche Größe fest, die überall in der App für Tasse, Esslöffel und Teelöffel verwendet wird.",
    resultDigits: "Angezeigte Stellen",
    resultDigitsHint: "Begrenzt, wie viele signifikante Stellen ein Ergebnis anzeigen darf. Die Rundung auf signifikante Stellen greift weiterhin, wenn sie aus dem Ausdruck ablesbar ist; hier werden nur lange Rohwerte wie 3,677493750 abgeschnitten. Wird ein Ergebnis gekürzt, steht der ungekürzte Wert darunter. Für Zahlen mit mehr als 10 Stellen „Ohne Begrenzung“ wählen – dann erscheinen Gleitkomma-Rohwerte wie 0,30000000000000004 vollständig.",
    resultDigitsOption: "{count} Stellen",
    resultDigitsUnlimited: "Ohne Begrenzung",
    expressionTextSize: "Schriftgröße der Ausdrücke",
    expressionTextSizeHint: "Größe der Ausdrücke und Ergebnisse im Rechner sowie der Ausdrücke in den Rechenheften.",
    expressionTextSizeStandard: "Standard",
    expressionTextSizeLarge: "Groß",
    expressionTextSizeExtraLarge: "Sehr groß",
    standardUSShort: "USA",
    standardJISShort: "JIS",
    standardUS: "US-Standard (Tasse ≈ 236,6 mL)",
    standardJIS: "Japanischer JIS-Standard (Tasse = 200 mL)",
    standardMetricShort: "Metrisch",
    standardMetric: "Metrisch (Tasse = 250 ml, EL = 15 ml)",
    standardAUShort: "Australien",
    standardAU: "Australisch (Tasse = 250 ml, EL = 20 ml)",
    customUnits: "Eigene Einheiten",
    customUnitsHint: "Definiere eine eigene Einheit als Vielfaches (0.303m) oder als Formel in x ((x-32)*5/9*K + 273.15*K). Symbole, die integrierte Einheiten bereits verwenden, sind nicht zulässig.",
    customUnitSymbolPlaceholder: "Symbol",
    customUnitDefinitionPlaceholder: "Definition",
    customUnitAdd: "Hinzufügen",
    customUnitDelete: "Löschen",
    customUnitEmpty: "Noch keine eigenen Einheiten.",
    customUnitCount: "{count} eigene Einheiten",
    customUnitSaveFailed: "Die eigene Einheit konnte auf diesem Gerät nicht gespeichert werden.",
    resetPresetsTitle: "Vordefinierte Rechenhefte zurücksetzen",
    resetPresetsHint: "Setzt alle integrierten Rechenhefte auf ihre ursprünglichen Werte zurück und verwirft alle Bearbeitungen, die du daran vorgenommen hast. Rechenhefte, die du selbst erstellt hast, sind davon nicht betroffen.",
    resetPresetsButton: "Vordefinierte zurücksetzen",
    resetPresetsConfirmMessage: "Dadurch werden alle integrierten (vordefinierten) Rechenhefte auf ihre ursprünglichen Standardwerte zurückgesetzt, wodurch alle Bearbeitungen, die du daran vorgenommen hast, verworfen werden. Rechenhefte, die du selbst erstellt hast, bleiben erhalten und sind davon nicht betroffen. Das kann nicht rückgängig gemacht werden.",
    resetPresetsDone: "Die vordefinierten Rechenhefte wurden zurückgesetzt.",
    cancel: "Abbrechen",
    backupSectionTitle: "Sicherung und Wiederherstellung",
    backupNotebooksTitle: "Rechenhefte",
    backupNotebooksExportOwn: "Eigene Rechenhefte exportieren",
    backupNotebooksExportOwnHint: "Exportiert die Rechenhefte, die du selbst erstellt hast, sowie alle Bearbeitungen an vordefinierten Rechenheften. Die vordefinierten Rechenhefte selbst sind nicht enthalten.",
    backupNotebooksExportAllPresets: "Mit allen vordefinierten exportieren (Pro)",
    backupNotebooksExportAllPresetsHint: "Enthält alle vordefinierten Rechenhefte als JSON, damit du viele Werte auf einmal bearbeiten und die Datei wieder importieren kannst. Übernommen wird nur, was du geändert hast; unveränderte Rechenhefte erhalten weiterhin App-Updates und regionale Standardwerte.",
    backupNotebooksMerge: "Zusammenführen, Übereinstimmungen ersetzen",
    backupNotebooksReplace: "Alle Rechenhefte ersetzen",
    backupNotebooksExportDone: "Sicherung der Rechenhefte exportiert.",
    backupNotebooksImportDone: "{count} Rechenhefte importiert.",
    backupNotebooksReplaceConfirm: "Alle deine Rechenhefte durch die aus dieser Datei ersetzen? Vordefinierte Rechenhefte bleiben erhalten. Das kann nicht rückgängig gemacht werden.",
    backupPresetOverrideTitle: "Bearbeitungen an vordefinierten Rechenheften",
    backupPresetOverrideWarning: "Dieses Backup enthält Bearbeitungen an {count} vordefinierten Rechenheften. Beim Importieren wird der aktuelle Inhalt auf diesem Gerät überschrieben.",
    backupImportContinue: "Importieren",
    backupPresetOverridesApplied: "{count} Bearbeitungen an vordefinierten Rechenheften übernommen.",
    backupCustomUnitOverrideTitle: "Bearbeitungen an eigenen Einheiten",
    backupCustomUnitOverrideWarning: "Dieses Backup enthält {count} eigene Einheiten, die sich von denen auf diesem Gerät unterscheiden. Beim Importieren werden sie überschrieben.",
    backupCustomUnitsImported: "{count} eigene Einheiten importiert.",
    backupHistoryTitle: "Berechnungsverlauf", backupHistoryHint: "Exportiert die Zeilen des Rechners als CSV: Datum, Ausdruck, Ergebnis und Einheit (Pro).", backupHistoryExport: "CSV exportieren", backupHistoryDone: "CSV exportiert.", backupHistoryEmpty: "Noch keine Berechnungen.",
    backupConstantsTitle: "Globale Konstanten",
    backupConstantsExport: "Exportieren",
    backupConstantsMerge: "Zusammenführen, Übereinstimmungen ersetzen",
    backupConstantsReplace: "Alle Konstanten ersetzen",
    backupConstantsClearAll: "Alle löschen",
    backupConstantsRestore: "Wiederherstellen",
    backupConstantsExportDone: "Sicherung der Konstanten exportiert.",
    backupConstantsImportDone: "{count} Konstanten importiert.",
    backupConstantsClearConfirm: "Alle gespeicherten Konstanten löschen? Der zuletzt gelöschte Satz kann wiederhergestellt werden.",
    backupConstantsCleared: "Konstanten gelöscht. Du kannst sie auf diesem Gerät wiederherstellen.",
    backupConstantsRestored: "Gelöschte Konstanten wiederhergestellt.",
    backupConstantsReplaceConfirm: "Alle gespeicherten Konstanten durch die aus dieser Datei ersetzen? Das kann nicht rückgängig gemacht werden.",
    backupGenericError: "Etwas ist schiefgelaufen. Bitte versuche es erneut.",
    proPreviewActive: "Der Pro-Vorschaumodus ist aktiviert — das ist kein echter Kauf.",
  },
  fr: {
    calculator: "UnitCalc",
    calculatorSubtitle: "Calcule en unités SI. Affiche dans des unités compatibles.",
    notebook: "Carnets",
    constants: "Bibliothèque",
    pro: "Pro",
    examples: "Commencer avec des exemples",
    examplesHint: "Choisis un exemple pour charger l'expression, l'unité d'affichage et le résultat.",
    expression: "Expression",
    expressionHint: "Prend en charge ×, ÷, les parenthèses, les constantes et les fonctions mathématiques avancées",
    result: "Résultat",
    displayUnit: "Unité d'affichage",
    compatibleOnly: "Seules les unités de même dimension sont affichées.",
    enterUnit: "Saisir une unité",
    enterUnitHint: "Choisis une catégorie, puis touche une unité pour l'ajouter à l'expression.",
    settings: "Préférences",
    language: "Langue de l'app",
    units: "Système d'unités préféré",
    systemMetric: "Métrique",
    systemUS: "Coutumier américain",
    systemUK: "Impérial / Royaume-Uni",
    systemHint: "Ta préférence privilégie des unités familières sans changer la précision des calculs en SI.",
    theme: "Apparence",
    themeSystemShort: "Système",
    themeSystem: "Système",
    themeLight: "Clair",
    themeDark: "Sombre",
    themeHint: "Choisis Clair ou Sombre pour remplacer le réglage de ton appareil, ou suis le système.",
    adsTitle: "Publicités",
    adsHint: "La version gratuite affiche une petite bannière publicitaire. Passe à Pro pour la retirer.",
    adsFreeActive: "Les publicités sont masquées.",
    adsUpgrade: "Voir les offres Pro",
    region: "Région",
    privacyPolicy: "Politique de confidentialité",
    saved: "Enregistré",
    measuringStandard: "Norme de tasse et cuillère",
    measuringStandardHint: "Définit la contenance réelle utilisée pour tasse, cuillère à soupe et cuillère à café dans toute l'app.",
    resultDigits: "Chiffres affichés",
    resultDigitsHint: "Limite le nombre de chiffres significatifs qu'un résultat peut afficher. L'arrondi aux chiffres significatifs s'applique toujours lorsqu'il est lisible dans l'expression ; seules les valeurs brutes longues comme 3,677493750 sont coupées ici. Lorsqu'un résultat est coupé, la valeur non coupée apparaît en dessous. Choisissez « Sans limite » pour les nombres de plus de 10 chiffres : les valeurs brutes en virgule flottante s'affichent alors en entier, comme 0,30000000000000004.",
    resultDigitsOption: "{count} chiffres",
    resultDigitsUnlimited: "Sans limite",
    expressionTextSize: "Taille du texte des expressions",
    expressionTextSizeHint: "Taille des expressions et des résultats dans la calculatrice, et des expressions dans les carnets.",
    expressionTextSizeStandard: "Standard",
    expressionTextSizeLarge: "Grande",
    expressionTextSizeExtraLarge: "Très grande",
    standardUSShort: "É.-U.",
    standardJISShort: "JIS",
    standardUS: "Norme américaine (tasse ≈ 236,6 mL)",
    standardJIS: "Norme JIS japonaise (tasse = 200 mL)",
    standardMetricShort: "Métrique",
    standardMetric: "Métrique (tasse = 250 mL, c. à soupe = 15 mL)",
    standardAUShort: "Australie",
    standardAU: "Australien (tasse = 250 mL, c. à soupe = 20 mL)",
    customUnits: "Unités personnalisées",
    customUnitsHint: "Définissez votre propre unité comme multiple (0.303m) ou comme formule en x ((x-32)*5/9*K + 273.15*K). Les symboles déjà utilisés par les unités intégrées ne sont pas acceptés.",
    customUnitSymbolPlaceholder: "Symbole",
    customUnitDefinitionPlaceholder: "Définition",
    customUnitAdd: "Ajouter",
    customUnitDelete: "Supprimer",
    customUnitEmpty: "Aucune unité personnalisée pour l'instant.",
    customUnitCount: "{count} unités personnalisées",
    customUnitSaveFailed: "Impossible d'enregistrer l'unité personnalisée sur cet appareil.",
    resetPresetsTitle: "Réinitialiser les carnets prédéfinis",
    resetPresetsHint: "Restaure tous les carnets intégrés à leurs valeurs d'origine, en annulant les modifications que tu y as apportées. Les carnets que tu as créés toi-même ne sont pas concernés.",
    resetPresetsButton: "Réinitialiser les prédéfinis",
    resetPresetsConfirmMessage: "Cela restaure tous les carnets intégrés (prédéfinis) à leurs valeurs d'origine, en annulant les modifications que tu y as apportées. Les carnets que tu as créés toi-même sont conservés et ne sont pas concernés. Cette action est irréversible.",
    resetPresetsDone: "Les carnets prédéfinis ont été réinitialisés.",
    cancel: "Annuler",
    backupSectionTitle: "Sauvegarde et restauration",
    backupNotebooksTitle: "Carnets",
    backupNotebooksExportOwn: "Exporter mes carnets",
    backupNotebooksExportOwnHint: "Exporte les carnets que tu as créés toi-même, ainsi que les modifications apportées aux carnets prédéfinis. Les carnets prédéfinis eux-mêmes ne sont pas inclus.",
    backupNotebooksExportAllPresets: "Exporter avec tous les prédéfinis (Pro)",
    backupNotebooksExportAllPresetsHint: "Inclut tous les carnets prédéfinis en JSON pour modifier de nombreuses valeurs d'un coup et réimporter le fichier. Seul ce que tu as modifié est appliqué ; les carnets non modifiés continuent de recevoir les mises à jour de l'app et les valeurs régionales.",
    backupNotebooksMerge: "Fusionner et remplacer les correspondances",
    backupNotebooksReplace: "Remplacer tous les carnets",
    backupNotebooksExportDone: "Sauvegarde des carnets exportée.",
    backupNotebooksImportDone: "{count} carnets importés.",
    backupNotebooksReplaceConfirm: "Remplacer tous vos carnets par ceux de ce fichier ? Les carnets prédéfinis sont conservés. Cette action est irréversible.",
    backupPresetOverrideTitle: "Modifications de carnets prédéfinis",
    backupPresetOverrideWarning: "Cette sauvegarde contient des modifications de {count} carnets prédéfinis. L'importation écrasera leur contenu actuel sur cet appareil.",
    backupImportContinue: "Importer",
    backupPresetOverridesApplied: "{count} modifications de carnets prédéfinis appliquées.",
    backupCustomUnitOverrideTitle: "Modifications d'unités personnalisées",
    backupCustomUnitOverrideWarning: "Cette sauvegarde contient {count} unités personnalisées qui diffèrent de celles présentes sur cet appareil. L'importation les écrasera.",
    backupCustomUnitsImported: "{count} unités personnalisées importées.",
    backupHistoryTitle: "Historique des calculs", backupHistoryHint: "Exporte les lignes de la calculatrice en CSV : date, expression, résultat et unité (Pro).", backupHistoryExport: "Exporter en CSV", backupHistoryDone: "CSV exporté.", backupHistoryEmpty: "Aucun calcul pour l'instant.",
    backupConstantsTitle: "Constantes globales",
    backupConstantsExport: "Exporter",
    backupConstantsMerge: "Fusionner et remplacer les correspondances",
    backupConstantsReplace: "Remplacer toutes les constantes",
    backupConstantsClearAll: "Tout effacer",
    backupConstantsRestore: "Restaurer",
    backupConstantsExportDone: "Sauvegarde des constantes exportée.",
    backupConstantsImportDone: "{count} constantes importées.",
    backupConstantsClearConfirm: "Effacer toutes les constantes enregistrées ? Vous pourrez restaurer le dernier ensemble effacé.",
    backupConstantsCleared: "Constantes effacées. Vous pouvez les restaurer depuis cet appareil.",
    backupConstantsRestored: "Constantes effacées restaurées.",
    backupConstantsReplaceConfirm: "Remplacer toutes les constantes enregistrées par celles de ce fichier ? Cette action est irréversible.",
    backupGenericError: "Une erreur est survenue. Veuillez réessayer.",
    proPreviewActive: "Le mode d'aperçu Pro est activé — ce n'est pas un véritable achat.",
  },
};

// lib/units.ts の BASE_UNIT_GROUPS（18グループ）と1対1で揃える必要がある。
// キーが欠けると unitGroupLabel が生の group id をそのままUIに出してしまう
// （実際に amount が抜けていて "amount" という文字列が表示されるバグがあった）。
// 単位グループの表示名は lib/unit-group-names.ts に移した（エラーメッセージからも参照するため）。
const GROUP_NAMES = UNIT_GROUP_NAMES;

const GlobalSettingsContext = createContext<GlobalSettings | null>(null);

export function GlobalSettingsProvider({ children }: { children: ReactNode }) {
  const deviceLocale = Localization.useLocales()[0];
  const defaultLanguage: AppLanguage = resolveDeviceLanguage(deviceLocale?.languageTag, deviceLocale?.languageCode);
  const [language, setLanguageState] = useState<AppLanguage>(defaultLanguage);
  const [unitSystem, setUnitSystemState] = useState<UnitSystem>(() => resolveDefaultUnitSystem(deviceLocale));
  const [measuringStandard, setMeasuringStandardState] = useState<MeasuringStandard>(() => resolveDefaultMeasuringStandard(deviceLocale, defaultLanguage));
  const [resultDigits, setResultDigitsState] = useState<number>(DEFAULT_RESULT_DIGITS);
  const [expressionTextSize, setExpressionTextSizeState] = useState<ExpressionTextSize>(DEFAULT_EXPRESSION_TEXT_SIZE);
  const [isReady, setIsReady] = useState(false);
  const [hasSeenOnboarding, setHasSeenOnboarding] = useState(false);

  // 利用者が明示的に選んだ設定を覚えておく。このeffectは端末のロケールが変わると
  // 再実行されるが、そのとき AsyncStorage を読み終わるまでの間に**選択済みの規格を
  // ロケール既定値で上書きしてはいけない**（`applyMeasuringStandard` は lib/units.ts の
  // 可変状態を即座に書き換えるので、その隙間に 1cup の量が変わってしまう）。
  const storedPreferencesRef = useRef<{ unitSystem: UnitSystem | null; measuringStandard: MeasuringStandard | null }>({ unitSystem: null, measuringStandard: null });

  useEffect(() => {
    // lib/units.ts はモジュール内の可変状態でcup/tbsp/tspの値を持つため、Reactのstateより先に
    // （同じ関数の中で）反映させる。useEffectの依存配列経由で追従させると1回分遅れて反映される。
    applyMeasuringStandard(storedPreferencesRef.current.measuringStandard ?? resolveDefaultMeasuringStandard(deviceLocale, defaultLanguage));

    Promise.all([AsyncStorage.getItem(LANGUAGE_KEY), AsyncStorage.getItem(UNIT_SYSTEM_KEY), AsyncStorage.getItem(ONBOARDING_SEEN_KEY), AsyncStorage.getItem(MEASURING_STANDARD_KEY), AsyncStorage.getItem(RESULT_DIGITS_KEY), AsyncStorage.getItem(EXPRESSION_TEXT_SIZE_KEY)])
      .then(([storedLanguage, storedUnitSystem, storedOnboardingSeen, storedMeasuringStandard, storedResultDigits, storedExpressionTextSize]) => {
        const resolvedLanguage = isAppLanguage(storedLanguage) ? storedLanguage : defaultLanguage;
        if (isAppLanguage(storedLanguage)) setLanguageState(storedLanguage);
        if (storedOnboardingSeen === "true") setHasSeenOnboarding(true);
        const savedUnitSystem = storedUnitSystem === "metric" || storedUnitSystem === "us" || storedUnitSystem === "uk" ? storedUnitSystem : null;
        const savedStandard = isMeasuringStandard(storedMeasuringStandard) ? storedMeasuringStandard : null;
        storedPreferencesRef.current = { unitSystem: savedUnitSystem, measuringStandard: savedStandard };
        // **保存値が無いときも必ずstateを更新する。** useStateの初期値関数は初回しか走らないので、
        // ここで else を省くと端末のロケールが変わっても前の unitSystem が残ってしまう。
        setUnitSystemState(savedUnitSystem ?? resolveDefaultUnitSystem(deviceLocale));
        const resolvedStandard = savedStandard ?? resolveDefaultMeasuringStandard(deviceLocale, resolvedLanguage);
        applyMeasuringStandard(resolvedStandard);
        setMeasuringStandardState(resolvedStandard);
        setResultDigitsState(parseStoredResultDigits(storedResultDigits));
        setExpressionTextSizeState(parseStoredExpressionTextSize(storedExpressionTextSize));
      })
      .catch(() => undefined)
      .finally(() => setIsReady(true));
  }, [defaultLanguage, deviceLocale]);

  const setLanguage = useCallback(async (nextLanguage: AppLanguage) => {
    setLanguageState(nextLanguage);
    await AsyncStorage.setItem(LANGUAGE_KEY, nextLanguage);
  }, []);

  const setUnitSystem = useCallback(async (nextSystem: UnitSystem) => {
    setUnitSystemState(nextSystem);
    // refも同時に更新する。ここを忘れると、設定を変えたあとに端末のロケールが変わったとき
    // 上のeffectが「保存値なし」と判断してロケール既定値へ戻してしまう。
    storedPreferencesRef.current = { ...storedPreferencesRef.current, unitSystem: nextSystem };
    await AsyncStorage.setItem(UNIT_SYSTEM_KEY, nextSystem);
  }, []);

  const setMeasuringStandard = useCallback(async (nextStandard: MeasuringStandard) => {
    applyMeasuringStandard(nextStandard);
    setMeasuringStandardState(nextStandard);
    storedPreferencesRef.current = { ...storedPreferencesRef.current, measuringStandard: nextStandard };
    await AsyncStorage.setItem(MEASURING_STANDARD_KEY, nextStandard);
  }, []);

  const setResultDigits = useCallback(async (nextDigits: number) => {
    setResultDigitsState(nextDigits);
    await AsyncStorage.setItem(RESULT_DIGITS_KEY, String(nextDigits));
  }, []);

  const setExpressionTextSize = useCallback(async (nextSize: ExpressionTextSize) => {
    setExpressionTextSizeState(nextSize);
    await AsyncStorage.setItem(EXPRESSION_TEXT_SIZE_KEY, nextSize);
  }, []);

  const completeOnboarding = useCallback(async () => {
    setHasSeenOnboarding(true);
    await AsyncStorage.setItem(ONBOARDING_SEEN_KEY, "true");
  }, []);

  // 端末のlanguageTagが選択中の言語と同じ言語コードなら、それをそのまま使う
  // （例: 選択言語が"en"で端末が"en-GB"/"en-AU"なら地域差のある実際のタグを尊重する）。
  // 一致しない場合はLANGUAGE_METAのデフォルトロケールにフォールバックする。
  // 比較は必ず「両側の言語コード部分」で行う。選択言語側にも pt-BR のように地域が付くことが
  // あるため、選択言語をそのまま比べると pt-BR を選んだ端末の pt-PT / pt-BR が一致せず、
  // 数値の地域差(小数点・桁区切り)が既定ロケールに落ちてしまう。
  const deviceLanguageTag = deviceLocale?.languageTag;
  const deviceLanguageCode = deviceLanguageTag?.split("-")[0]?.toLowerCase();
  const selectedLanguageCode = language.split("-")[0].toLowerCase();
  const locale = deviceLanguageTag && deviceLanguageCode === selectedLanguageCode ? deviceLanguageTag : LANGUAGE_META[language].locale;
  const currencyCode = deviceLocale?.currencyCode ?? null;
  const regionCode = deviceLocale?.regionCode ?? null;
  const value = useMemo<GlobalSettings>(() => ({
    language,
    locale,
    currencyCode,
    regionCode,
    unitSystem,
    measuringStandard,
    isReady,
    hasSeenOnboarding,
    setLanguage,
    setUnitSystem,
    setMeasuringStandard,
    resultDigits,
    setResultDigits,
    expressionTextSize,
    setExpressionTextSize,
    completeOnboarding,
    t: (key) => COPY[language][key],
    unitGroupLabel: (groupId) => GROUP_NAMES[groupId]?.[language] ?? groupId,
  }), [completeOnboarding, currencyCode, expressionTextSize, hasSeenOnboarding, isReady, language, locale, measuringStandard, regionCode, resultDigits, setExpressionTextSize, setLanguage, setMeasuringStandard, setResultDigits, setUnitSystem, unitSystem]);

  return <GlobalSettingsContext.Provider value={value}>{children}</GlobalSettingsContext.Provider>;
}

export function useGlobalSettings() {
  const value = useContext(GlobalSettingsContext);
  if (!value) throw new Error("GlobalSettingsProvider の内部で使用してください。");
  return value;
}

import { APP_LANGUAGES, type LocalizedText } from "./i18n";
import { dimensionlessLabel, languageFromLocale, UnitError } from "./unit-errors";

export type Dimension = [number, number, number, number, number, number, number];

export type Quantity = {
  siValue: number;
  dimension: Dimension;
};

export type SavedConstant = {
  symbol: string;
  expression: string;
  quantity: Quantity;
  createdAt: string;
};

export type CustomFunctionDefinition = {
  name: string;
  parameters: string[];
  expression: string;
};

export type UnitOption = {
  symbol: string;
  label: string;
  /** 同じ単位を指す別表記。入力の解釈、検索、表記ゆれの修正候補に使う。 */
  aliases?: string[];
  /** 記号だけでは分かりにくい単位に添える読み。 */
  name?: LocalizedText;
};

export type UnitSystem = "metric" | "us" | "uk";

export type UnitGroup = {
  id: string;
  label: string;
  dimension: Dimension;
  units: UnitOption[];
};

export type UnitRegistration = {
  status: "registered" | "supported" | "unknown";
  group?: UnitGroup;
  unit?: UnitOption;
  /** 別表記で入力された場合の正式な記号。 */
  canonical?: string;
  /** 一致した別表記そのもの。 */
  matchedAlias?: string;
};

type UnitDefinition = {
  scale: number;
  dimension: Dimension;
  offset?: number;
};

type Token =
  | { type: "quantity"; value: Quantity }
  | { type: "identifier"; value: string }
  | { type: "operator"; value: "+" | "-" | "*" | "/" | "^" | "!" }
  | { type: "comma" }
  | { type: "leftParen" }
  | { type: "rightParen" };

/**
 * 識別子（ローカル定数名など）で追加的に使えるUnicode文字。
 * 数式表示（LaTeX）の変数と揃えた記号（下付き文字・ギリシャ文字）をそのまま実体の記号名として
 * 使えるようにするための拡張。tokenize()・parseConstantDefinition()（本ファイル）に加え、
 * lib/notebook-engine.ts・lib/unit-input.ts でも同じ文字集合を使い、ルールがずれないようにする。
 *
 * 除外した文字とその理由:
 * - Ω（ギリシャ大文字オメガ、U+03A9）: オーム単位の記号そのもの。ギリシャ大文字の範囲は
 *   Α-Ψ（U+0391-U+03A8）までにして明示的にΩを外している。
 * - µ（マイクロ記号、U+00B5）: SI接頭辞（マイクロ）専用の文字。識別子には含めない。
 * - %, °: 単位の記号。tokenize() には単位専用のフォールバック分岐が別にある。
 * ギリシャ小文字のμ（mu, U+03BC。マイクロ記号µ U+00B5とは別のコードポイント）は識別子として
 * 許可しても安全: tokenize() では「数値の直後に続く単位」の分岐が識別子の分岐より先に評価されるため、
 * 「2μm」は引き続き2マイクロメートルという単位として解釈され、式中に単独で現れる「μ」だけが
 * 識別子（定数名）として解決される。
 */
export const UNICODE_IDENTIFIER_EXTRA_CHARS =
  "Α-Ψ" + // ギリシャ大文字 Α-Ψ（Ωは除外）
  "α-ω" + // ギリシャ小文字 α-ω（μを含む）
  "₀-₉" + // 下付き数字 ₀-₉
  "ₐ-ₜ" + // 下付き小文字 ₐₑₕₖₗₘₙₒₚₛₜ など
  "ᵢ-ᵪ" + // 下付き小文字 ᵢᵣᵤᵥ とギリシャ下付き ᵦᵧᵨᵩᵪ
  "ⱼ"; // 下付き小文字 j（ⱼ）

/** 識別子の1文字目・2文字目以降に使える文字クラス（角括弧の中身のみ。両方とも同じ集合で問題ない）。 */
export const IDENTIFIER_START_CHAR_CLASS = `A-Za-z_${UNICODE_IDENTIFIER_EXTRA_CHARS}`;
export const IDENTIFIER_BODY_CHAR_CLASS = `A-Za-z0-9_${UNICODE_IDENTIFIER_EXTRA_CHARS}`;

/** 識別子（定数名）全体にマッチする正規表現。入力の先頭からの部分一致に使う（^始まり、末尾アンカーなし）。 */
/**
 * 数値トークンの規則（指数表記を含む）。
 *
 * 評価器と、入力解析（lib/unit-input.ts の analyzeExpression）で**必ず同じ規則を使う**ためにexportする。
 * 以前は解析側が独自に `[0-9.]` の並びだけを数値とみなしていたため、`2e-6C` の指数部が
 * `e` / `-` / `6` に割れて `e` が「使えない単位」として赤く表示され、`8.99e9N` に至っては
 * `e9N` ごと不明な単位になっていた（エンジンは正しく計算できているのに解析側だけが誤判定する、
 * という食い違い）。規則を2箇所に持つとまた必ずずれるので、ここを唯一の情報源にする。
 */
export const NUMBER_TOKEN_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

// `#3` は電卓の過去の行の参照（lib/history-auto-constants.ts）。**文字クラスには足さない**——足すと
// `#3 = 5cm` のような定数の定義まで通り、行の参照と衝突する。
export const LINE_REFERENCE_PATTERN = /^#[1-9][0-9]*/;
export const IDENTIFIER_PATTERN = new RegExp(`^(?:${LINE_REFERENCE_PATTERN.source.slice(1)}|[${IDENTIFIER_START_CHAR_CLASS}][${IDENTIFIER_BODY_CHAR_CLASS}]*)`, "u");

const ZERO: Dimension = [0, 0, 0, 0, 0, 0, 0];
const DIMENSIONS = {
  length: [1, 0, 0, 0, 0, 0, 0],
  mass: [0, 1, 0, 0, 0, 0, 0],
  time: [0, 0, 1, 0, 0, 0, 0],
  current: [0, 0, 0, 1, 0, 0, 0],
  temperature: [0, 0, 0, 0, 1, 0, 0],
  amount: [0, 0, 0, 0, 0, 1, 0],
  luminousIntensity: [0, 0, 0, 0, 0, 0, 1],
} as const satisfies Record<string, Dimension>;

const BASE_UNIT_GROUPS: UnitGroup[] = [
  { id: "length", label: "長さ", dimension: DIMENSIONS.length, units: [{ symbol: "m", label: "m" }, { symbol: "km", label: "km" }, { symbol: "cm", label: "cm" }, { symbol: "mm", label: "mm" }, { symbol: "µm", label: "µm" }, { symbol: "in", label: "in" }, { symbol: "ft", label: "ft" }, { symbol: "yd", label: "yd" }, { symbol: "mi", label: "mi" }, { symbol: "au", label: "au" }, { symbol: "ly", label: "ly" }] },
  { id: "area", label: "面積", dimension: [2, 0, 0, 0, 0, 0, 0], units: [{ symbol: "m²", label: "m²" }, { symbol: "km²", label: "km²" }, { symbol: "cm²", label: "cm²" }, { symbol: "mm²", label: "mm²" }, { symbol: "in²", label: "in²" }, { symbol: "ft²", label: "ft²" }, { symbol: "yd²", label: "yd²" }, { symbol: "acre", label: "acre" }] },
  { id: "volume", label: "体積", dimension: [3, 0, 0, 0, 0, 0, 0], units: [{ symbol: "m³", label: "m³" }, { symbol: "L", label: "L" }, { symbol: "mL", label: "mL" }, { symbol: "cm³", label: "cm³" }, { symbol: "gal", label: "gal" }, { symbol: "qt", label: "qt" }, { symbol: "pt", label: "pt" }, { symbol: "cup", label: "cup" }, { symbol: "tbsp", label: "tbsp" }, { symbol: "tsp", label: "tsp" }] },
  { id: "time", label: "時間", dimension: DIMENSIONS.time, units: [{ symbol: "s", label: "s" }, { symbol: "ms", label: "ms" }, { symbol: "min", label: "min" }, { symbol: "h", label: "h" }, { symbol: "d", label: "d" }, { symbol: "yr", label: "yr" }] },
  { id: "mass", label: "質量", dimension: DIMENSIONS.mass, units: [{ symbol: "kg", label: "kg" }, { symbol: "g", label: "g" }, { symbol: "mg", label: "mg" }, { symbol: "t", label: "t" }, { symbol: "lb", label: "lb" }, { symbol: "oz", label: "oz" }, { symbol: "st", label: "st" }] },
  { id: "temperature", label: "温度", dimension: DIMENSIONS.temperature, units: [{ symbol: "K", label: "K" }, { symbol: "°C", label: "°C" }, { symbol: "°F", label: "°F" }] },
  { id: "velocity", label: "速度", dimension: [1, 0, -1, 0, 0, 0, 0], units: [{ symbol: "m/s", label: "m/s" }, { symbol: "km/s", label: "km/s" }, { symbol: "m/min", label: "m/min" }, { symbol: "km/min", label: "km/min" }, { symbol: "m/h", label: "m/h" }, { symbol: "km/h", label: "km/h" }, { symbol: "cm/s", label: "cm/s" }, { symbol: "kine", label: "kine" }, { symbol: "ft/s", label: "ft/s" }, { symbol: "mph", label: "mph" }, { symbol: "kt", label: "kt" }] },
  // units[].label は単位チップとしてそのまま画面に出るので、記号だけにして言語非依存に保つ。
  // 以前 G だけ "G (標準重力)" と日本語の補足が入っていて、英語UIでも日本語が出ていた。
  // 単位の正式名称は UNIT_META の name(LocalizedText) と lib/unit-explanations.ts が持っている。
  { id: "acceleration", label: "加速度", dimension: [1, 0, -2, 0, 0, 0, 0], units: [{ symbol: "m/s²", label: "m/s²" }, { symbol: "cm/s²", label: "cm/s²" }, { symbol: "Gal", label: "Gal (gal)" }, { symbol: "mGal", label: "mGal" }, { symbol: "µGal", label: "µGal" }, { symbol: "G", label: "G" }, { symbol: "ft/s²", label: "ft/s²" }] },
  { id: "force", label: "力", dimension: [1, 1, -2, 0, 0, 0, 0], units: [{ symbol: "N", label: "N" }, { symbol: "kN", label: "kN" }, { symbol: "kgf", label: "kgf" }] },
  // 応力も圧力と同じ次元なのでこのグループが受ける。**N/mm² は MPa より後ろに置くこと**:
  // lib/display-unit.ts の自動選択は同じ倍率の候補を先に見つけたものだけ残すので、前に置くと
  // 応力の結果が MPa ではなく N/mm² と表示されるようになる（どちらも倍率1e6）。
  // kgf/cm² は倍率が10のべき乗でないため自動選択の候補には入らない（チップからは選べる）。
  { id: "pressure", label: "圧力", dimension: [-1, 1, -2, 0, 0, 0, 0], units: [{ symbol: "Pa", label: "Pa" }, { symbol: "hPa", label: "hPa" }, { symbol: "kPa", label: "kPa" }, { symbol: "MPa", label: "MPa" }, { symbol: "N/mm²", label: "N/mm²" }, { symbol: "GPa", label: "GPa" }, { symbol: "bar", label: "bar" }, { symbol: "psi", label: "psi" }, { symbol: "ksi", label: "ksi" }, { symbol: "atm", label: "atm" }, { symbol: "kgf/cm²", label: "kgf/cm²" }] },
  { id: "energy", label: "エネルギー", dimension: [2, 1, -2, 0, 0, 0, 0], units: [{ symbol: "J", label: "J" }, { symbol: "kJ", label: "kJ" }, { symbol: "Wh", label: "Wh" }, { symbol: "BTU", label: "BTU" }, { symbol: "cal", label: "cal" }, { symbol: "kcal", label: "kcal" }, { symbol: "eV", label: "eV" }] },
  { id: "power", label: "電力", dimension: [2, 1, -3, 0, 0, 0, 0], units: [{ symbol: "W", label: "W" }, { symbol: "kW", label: "kW" }, { symbol: "MW", label: "MW" }, { symbol: "hp", label: "hp" }, { symbol: "PS", label: "PS" }] },
  // 燃費（走行距離÷燃料）。次元は逆面積で、既存のどのグループとも衝突しない。
  // **逆向きの「100kmあたりの燃料」(L/100km) はグループにしない**。次元が面積と同じなので、
  // 足すと 3m × 4m のような普通の面積計算の単位チップに L/100km が混ざる。加えて
  // parseUnit は1因子あたり数字を許さないため "L/100km" は単位文字列として解釈できない。
  // 欧州向けのノートは「消費量 ÷ 距離 × 100km」を L で表示する形で扱う（lib/notebook-formulas）。
  { id: "fuelEconomy", label: "燃費", dimension: [-2, 0, 0, 0, 0, 0, 0], units: [{ symbol: "km/L", label: "km/L" }, { symbol: "mpg", label: "mpg" }, { symbol: "mpgUK", label: "mpg (imp)" }] },
  { id: "current", label: "電流", dimension: DIMENSIONS.current, units: [{ symbol: "A", label: "A" }, { symbol: "mA", label: "mA" }, { symbol: "µA", label: "µA" }] },
  { id: "voltage", label: "電圧", dimension: [2, 1, -3, -1, 0, 0, 0], units: [{ symbol: "V", label: "V" }, { symbol: "mV", label: "mV" }, { symbol: "kV", label: "kV" }] },
  { id: "frequency", label: "周波数", dimension: [0, 0, -1, 0, 0, 0, 0], units: [{ symbol: "Hz", label: "Hz" }, { symbol: "kHz", label: "kHz" }, { symbol: "MHz", label: "MHz" }, { symbol: "rpm", label: "rpm" }, { symbol: "bpm", label: "bpm" }] },
  { id: "angle", label: "角度", dimension: ZERO, units: [{ symbol: "rad", label: "rad" }, { symbol: "deg", label: "deg" }, { symbol: "°", label: "°" }] },
  { id: "ratio", label: "割合・無次元", dimension: ZERO, units: [{ symbol: "%", label: "%" }, { symbol: "ppm", label: "ppm" }] },
  { id: "amount", label: "物質量", dimension: DIMENSIONS.amount, units: [{ symbol: "mol", label: "mol" }, { symbol: "mmol", label: "mmol" }] },
  // 以下は計算ノートのプリセット定数を全件洗い出した結果、次元に対応するグループが無く単位チップが
  // 0件になっていた定数・手順のうち、物理量として名前が付いて単位のバリエーションが意味を持つものを追加した
  // （lib/unit-options.ts の compatibleUnitOptions からの参照先。詳細はnotebook-detail.tsxの単位チップ表示を参照）。
  { id: "density", label: "密度", dimension: [-3, 1, 0, 0, 0, 0, 0], units: [{ symbol: "kg/m³", label: "kg/m³" }, { symbol: "g/cm³", label: "g/cm³" }, { symbol: "g/mL", label: "g/mL" }, { symbol: "g/L", label: "g/L" }, { symbol: "g/m³", label: "g/m³" }] },
  { id: "resistance", label: "抵抗", dimension: [2, 1, -3, -2, 0, 0, 0], units: [{ symbol: "Ω", label: "Ω" }, { symbol: "mΩ", label: "mΩ" }, { symbol: "kΩ", label: "kΩ" }, { symbol: "MΩ", label: "MΩ" }] },
  { id: "charge", label: "電荷", dimension: [0, 0, 1, 1, 0, 0, 0], units: [{ symbol: "C", label: "C" }, { symbol: "mC", label: "mC" }, { symbol: "µC", label: "µC" }, { symbol: "nC", label: "nC" }, { symbol: "pC", label: "pC" }] },
  { id: "capacitance", label: "静電容量", dimension: [-2, -1, 4, 2, 0, 0, 0], units: [{ symbol: "F", label: "F" }, { symbol: "mF", label: "mF" }, { symbol: "µF", label: "µF" }, { symbol: "nF", label: "nF" }, { symbol: "pF", label: "pF" }] },
  { id: "magneticFlux", label: "磁束", dimension: [2, 1, -2, -1, 0, 0, 0], units: [{ symbol: "Wb", label: "Wb" }, { symbol: "mWb", label: "mWb" }, { symbol: "µWb", label: "µWb" }] },
  { id: "springConstant", label: "ばね定数", dimension: [0, 1, -2, 0, 0, 0, 0], units: [{ symbol: "N/m", label: "N/m" }, { symbol: "N/mm", label: "N/mm" }, { symbol: "N/cm", label: "N/cm" }, { symbol: "kN/m", label: "kN/m" }] },
  { id: "specificHeatCapacity", label: "比熱", dimension: [2, 0, -2, 0, -1, 0, 0], units: [{ symbol: "J/kg/K", label: "J/(kg·K)" }, { symbol: "kJ/kg/K", label: "kJ/(kg·K)" }, { symbol: "cal/g/K", label: "cal/(g·K)" }] },
  { id: "molarMass", label: "モル質量", dimension: [0, 1, 0, 0, 0, -1, 0], units: [{ symbol: "g/mol", label: "g/mol" }, { symbol: "kg/mol", label: "kg/mol" }] },
  { id: "molarEnergy", label: "モルエネルギー", dimension: [2, 1, -2, 0, 0, -1, 0], units: [{ symbol: "J/mol", label: "J/mol" }, { symbol: "kJ/mol", label: "kJ/mol" }] },
  { id: "molarConcentration", label: "モル濃度", dimension: [-3, 0, 0, 0, 0, 1, 0], units: [{ symbol: "mol/m³", label: "mol/m³" }, { symbol: "mol/L", label: "mol/L" }, { symbol: "mmol/L", label: "mmol/L" }] },
  { id: "areaMomentOfInertia", label: "断面二次モーメント", dimension: [4, 0, 0, 0, 0, 0, 0], units: [{ symbol: "m⁴", label: "m⁴" }, { symbol: "mm⁴", label: "mm⁴" }, { symbol: "cm⁴", label: "cm⁴" }, { symbol: "in⁴", label: "in⁴" }] },
  // 応力拡大係数・破壊靭性（K = Yσ√(πa)）。次元の指数に0.5が入る唯一のグループ。
  // 倍率1の Pa√m を必ず残すこと（lib/display-unit.ts の自動選択は倍率1の単位を持たないグループを
  // 対象外にするので、外すと `1.12*200MPa*sqrt(π*2mm)` が MPa√m ではなくSI表記で出る）。
  { id: "stressIntensity", label: "応力拡大係数", dimension: [-0.5, 1, -2, 0, 0, 0, 0], units: [{ symbol: "Pa√m", label: "Pa√m" }, { symbol: "MPa√m", label: "MPa√m" }, { symbol: "ksi√in", label: "ksi√in" }] },
];

type UnitMeta = { aliases?: string[]; name?: LocalizedText };

/**
 * 記号だけでは伝わりにくい単位に読みと別表記を添える。
 * aliases は入力の表記ゆれ検索・修正候補に使い、name は候補一覧の説明に使う。
 */
const UNIT_META: Record<string, UnitMeta> = {
  m: { aliases: ["meter", "metre", "meters", "メートル"], name: { en: "meter", ja: "メートル", es: "metro", "pt-BR": "metro", de: "Meter", fr: "mètre" } },
  km: { aliases: ["kilometer", "kilometre", "kilometers", "キロメートル"], name: { en: "kilometer", ja: "キロメートル", es: "kilómetro", "pt-BR": "quilômetro", de: "Kilometer", fr: "kilomètre" } },
  cm: { aliases: ["centimeter", "centimetre", "centimeters", "センチメートル"], name: { en: "centimeter", ja: "センチメートル", es: "centímetro", "pt-BR": "centímetro", de: "Zentimeter", fr: "centimètre" } },
  mm: { aliases: ["millimeter", "millimetre", "millimeters", "ミリメートル"], name: { en: "millimeter", ja: "ミリメートル", es: "milímetro", "pt-BR": "milímetro", de: "Millimeter", fr: "millimètre" } },
  "µm": { aliases: ["um", "micrometer", "micron", "マイクロメートル"], name: { en: "micrometer", ja: "マイクロメートル", es: "micrómetro", "pt-BR": "micrômetro", de: "Mikrometer", fr: "micromètre" } },
  in: { aliases: ["inch", "inches", "インチ"], name: { en: "inch", ja: "インチ", es: "pulgada", "pt-BR": "polegada", de: "Zoll", fr: "pouce" } },
  ft: { aliases: ["foot", "feet", "フィート"], name: { en: "foot", ja: "フィート", es: "pie", "pt-BR": "pé", de: "Fuß", fr: "pied" } },
  yd: { aliases: ["yard", "yards", "ヤード"], name: { en: "yard", ja: "ヤード", es: "yarda", "pt-BR": "jarda", de: "Yard", fr: "yard" } },
  mi: { aliases: ["mile", "miles", "マイル"], name: { en: "mile", ja: "マイル", es: "milla", "pt-BR": "milha", de: "Meile", fr: "mile terrestre" } },
  "m²": { aliases: ["m2", "m^2", "sqm", "平方メートル"], name: { en: "square meter", ja: "平方メートル", es: "metro cuadrado", "pt-BR": "metro quadrado", de: "Quadratmeter", fr: "mètre carré" } },
  "km²": { aliases: ["km2", "km^2", "平方キロメートル"], name: { en: "square kilometer", ja: "平方キロメートル", es: "kilómetro cuadrado", "pt-BR": "quilômetro quadrado", de: "Quadratkilometer", fr: "kilomètre carré" } },
  "cm²": { aliases: ["cm2", "cm^2", "平方センチメートル"], name: { en: "square centimeter", ja: "平方センチメートル", es: "centímetro cuadrado", "pt-BR": "centímetro quadrado", de: "Quadratzentimeter", fr: "centimètre carré" } },
  "mm²": { aliases: ["mm2", "mm^2", "平方ミリメートル"], name: { en: "square millimeter", ja: "平方ミリメートル", es: "milímetro cuadrado", "pt-BR": "milímetro quadrado", de: "Quadratmillimeter", fr: "millimètre carré" } },
  "in²": { aliases: ["in2", "in^2", "sqin", "平方インチ"], name: { en: "square inch", ja: "平方インチ", es: "pulgada cuadrada", "pt-BR": "polegada quadrada", de: "Quadratzoll", fr: "pouce carré" } },
  "ft²": { aliases: ["ft2", "ft^2", "sqft", "平方フィート"], name: { en: "square foot", ja: "平方フィート", es: "pie cuadrado", "pt-BR": "pé quadrado", de: "Quadratfuß", fr: "pied carré" } },
  "yd²": { aliases: ["yd2", "yd^2", "平方ヤード"], name: { en: "square yard", ja: "平方ヤード", es: "yarda cuadrada", "pt-BR": "jarda quadrada", de: "Quadratyard", fr: "yard carré" } },
  acre: { aliases: ["acres", "エーカー"], name: { en: "acre", ja: "エーカー", es: "acre", "pt-BR": "acre", de: "Acre", fr: "acre" } },
  "m³": { aliases: ["m3", "m^3", "立方メートル"], name: { en: "cubic meter", ja: "立方メートル", es: "metro cúbico", "pt-BR": "metro cúbico", de: "Kubikmeter", fr: "mètre cube" } },
  L: { aliases: ["l", "liter", "litre", "liters", "リットル"], name: { en: "liter", ja: "リットル", es: "litro", "pt-BR": "litro", de: "Liter", fr: "litre" } },
  mL: { aliases: ["ml", "milliliter", "millilitre", "ミリリットル"], name: { en: "milliliter", ja: "ミリリットル", es: "mililitro", "pt-BR": "mililitro", de: "Milliliter", fr: "millilitre" } },
  "cm³": { aliases: ["cm3", "cm^3", "cc", "立方センチメートル"], name: { en: "cubic centimeter", ja: "立方センチメートル", es: "centímetro cúbico", "pt-BR": "centímetro cúbico", de: "Kubikzentimeter", fr: "centimètre cube" } },
  gal: { aliases: ["gallon", "gallons", "ガロン"], name: { en: "gallon", ja: "ガロン", es: "galón", "pt-BR": "galão", de: "Gallone", fr: "gallon" } },
  qt: { aliases: ["quart", "quarts", "クォート"], name: { en: "quart", ja: "クォート", es: "cuarto de galón", "pt-BR": "quarto de galão", de: "Quart", fr: "quart de gallon" } },
  pt: { aliases: ["pint", "pints", "パイント"], name: { en: "pint", ja: "パイント", es: "pinta (unidad de volumen)", "pt-BR": "pinta (unidade de volume)", de: "Pint", fr: "pinte" } },
  s: { aliases: ["sec", "secs", "second", "seconds", "秒"], name: { en: "second", ja: "秒", es: "segundo", "pt-BR": "segundo", de: "Sekunde", fr: "seconde" } },
  ms: { aliases: ["msec", "msecs", "millisecond", "milliseconds", "ミリ秒"], name: { en: "millisecond", ja: "ミリ秒", es: "milisegundo", "pt-BR": "milissegundo", de: "Millisekunde", fr: "milliseconde" } },
  min: { aliases: ["mins", "minute", "minutes", "分"], name: { en: "minute", ja: "分", es: "minuto", "pt-BR": "minuto", de: "Minute", fr: "minute" } },
  h: { aliases: ["hr", "hrs", "hour", "hours", "時間"], name: { en: "hour", ja: "時間", es: "hora", "pt-BR": "hora", de: "Stunde", fr: "heure" } },
  d: { aliases: ["day", "days", "日"], name: { en: "day", ja: "日", es: "día", "pt-BR": "dia", de: "Tag", fr: "jour" } },
  kg: { aliases: ["kilogram", "kilograms", "キログラム"], name: { en: "kilogram", ja: "キログラム", es: "kilogramo", "pt-BR": "quilograma", de: "Kilogramm", fr: "kilogramme" } },
  g: { aliases: ["gram", "grams", "グラム"], name: { en: "gram", ja: "グラム", es: "gramo", "pt-BR": "grama", de: "Gramm", fr: "gramme" } },
  mg: { aliases: ["milligram", "milligrams", "ミリグラム"], name: { en: "milligram", ja: "ミリグラム", es: "miligramo", "pt-BR": "miligrama", de: "Milligramm", fr: "milligramme" } },
  t: { aliases: ["ton", "tonne", "tons", "トン"], name: { en: "tonne", ja: "トン", es: "tonelada", "pt-BR": "tonelada", de: "Tonne", fr: "tonne" } },
  lb: { aliases: ["lbs", "pound", "pounds", "ポンド"], name: { en: "pound", ja: "ポンド", es: "libra", "pt-BR": "libra", de: "Avoirdupois-Pfund", fr: "livre" } },
  oz: { aliases: ["ounce", "ounces", "オンス"], name: { en: "ounce", ja: "オンス", es: "onza", "pt-BR": "onça", de: "Unze", fr: "once" } },
  st: { aliases: ["stone", "stones", "ストーン"], name: { en: "stone", ja: "ストーン", es: "stone (unidad de masa británica)", "pt-BR": "stone (unidade de massa britânica)", de: "Stone (britische Masseeinheit)", fr: "stone (unité de masse britannique)" } },
  K: { aliases: ["kelvin", "ケルビン"], name: { en: "kelvin", ja: "ケルビン", es: "kelvin", "pt-BR": "kelvin", de: "Kelvin", fr: "kelvin" } },
  "°C": { aliases: ["degC", "celsius", "摂氏"], name: { en: "degree Celsius", ja: "摂氏", es: "grado Celsius", "pt-BR": "grau Celsius", de: "Grad Celsius", fr: "degré Celsius" } },
  "°F": { aliases: ["degF", "fahrenheit", "華氏"], name: { en: "degree Fahrenheit", ja: "華氏", es: "grado Fahrenheit", "pt-BR": "grau Fahrenheit", de: "Grad Fahrenheit", fr: "degré Fahrenheit" } },
  "m/s": { aliases: ["m/sec", "mps", "メートル毎秒"], name: { en: "meter per second", ja: "メートル毎秒", es: "metro por segundo", "pt-BR": "metro por segundo", de: "Meter pro Sekunde", fr: "mètre par seconde" } },
  "km/h": { aliases: ["km/hr", "km/hour", "kph", "kmh", "キロメートル毎時"], name: { en: "kilometer per hour", ja: "キロメートル毎時", es: "kilómetro por hora", "pt-BR": "quilômetro por hora", de: "Kilometer pro Stunde", fr: "kilomètre par heure" } },
  "m/min": { aliases: ["m/minute", "メートル毎分"], name: { en: "meter per minute", ja: "メートル毎分", es: "metro por minuto", "pt-BR": "metro por minuto", de: "Meter pro Minute", fr: "mètre par minute" } },
  "km/min": { aliases: ["キロメートル毎分"], name: { en: "kilometer per minute", ja: "キロメートル毎分", es: "kilómetro por minuto", "pt-BR": "quilômetro por minuto", de: "Kilometer pro Minute", fr: "kilomètre par minute" } },
  "km/s": { aliases: ["km/sec", "キロメートル毎秒"], name: { en: "kilometer per second", ja: "キロメートル毎秒", es: "kilómetro por segundo", "pt-BR": "quilômetro por segundo", de: "Kilometer pro Sekunde", fr: "kilomètre par seconde" } },
  "m/h": { aliases: ["m/hr", "m/hour", "メートル毎時"], name: { en: "meter per hour", ja: "メートル毎時", es: "metro por hora", "pt-BR": "metro por hora", de: "Meter pro Stunde", fr: "mètre par heure" } },
  "cm/s": { aliases: ["cm/sec", "センチメートル毎秒"], name: { en: "centimeter per second", ja: "センチメートル毎秒", es: "centímetro por segundo", "pt-BR": "centímetro por segundo", de: "Zentimeter pro Sekunde", fr: "centimètre par seconde" } },
  "ft/s": { aliases: ["ft/sec", "fps", "フィート毎秒"], name: { en: "foot per second", ja: "フィート毎秒", es: "pie por segundo", "pt-BR": "pé por segundo", de: "Fuß pro Sekunde", fr: "pied par seconde" } },
  mph: { aliases: ["mi/h", "mi/hr", "マイル毎時"], name: { en: "mile per hour", ja: "マイル毎時", es: "milla por hora", "pt-BR": "milha por hora", de: "Meile pro Stunde", fr: "mile terrestre par heure" } },
  kt: { aliases: ["knot", "knots", "ノット"], name: { en: "knot", ja: "ノット", es: "nudo", "pt-BR": "nó", de: "Knoten", fr: "nœud" } },
  "m/s²": { aliases: ["m/s2", "m/s^2", "メートル毎秒毎秒"], name: { en: "meter per second squared", ja: "メートル毎秒毎秒", es: "metro por segundo al cuadrado", "pt-BR": "metro por segundo ao quadrado", de: "Meter pro Sekunde zum Quadrat", fr: "mètre par seconde carrée" } },
  "cm/s²": { aliases: ["cm/s2", "cm/s^2"], name: { en: "centimeter per second squared", ja: "センチメートル毎秒毎秒", es: "centímetro por segundo al cuadrado", "pt-BR": "centímetro por segundo ao quadrado", de: "Zentimeter pro Sekunde zum Quadrat", fr: "centimètre par seconde carrée" } },
  "ft/s²": { aliases: ["ft/s2", "ft/s^2"], name: { en: "foot per second squared", ja: "フィート毎秒毎秒", es: "pie por segundo al cuadrado", "pt-BR": "pé por segundo ao quadrado", de: "Fuß pro Sekunde zum Quadrat", fr: "pied par seconde carrée" } },
  N: { aliases: ["newton", "newtons", "ニュートン"], name: { en: "newton", ja: "ニュートン", es: "newton", "pt-BR": "newton", de: "Newton", fr: "newton" } },
  kN: { aliases: ["kilonewton", "キロニュートン"], name: { en: "kilonewton", ja: "キロニュートン", es: "kilonewton", "pt-BR": "quilonewton", de: "Kilonewton", fr: "kilonewton" } },
  Pa: { aliases: ["pascal", "pascals", "パスカル"], name: { en: "pascal", ja: "パスカル", es: "pascal", "pt-BR": "pascal", de: "Pascal", fr: "pascal" } },
  kPa: { aliases: ["kilopascal", "キロパスカル"], name: { en: "kilopascal", ja: "キロパスカル", es: "kilopascal", "pt-BR": "quilopascal", de: "Kilopascal", fr: "kilopascal" } },
  MPa: { aliases: ["megapascal", "メガパスカル"], name: { en: "megapascal", ja: "メガパスカル", es: "megapascal", "pt-BR": "megapascal", de: "Megapascal", fr: "mégapascal" } },
  hPa: { aliases: ["hectopascal", "ヘクトパスカル"], name: { en: "hectopascal", ja: "ヘクトパスカル", es: "hectopascal", "pt-BR": "hectopascal", de: "Hektopascal", fr: "hectopascal" } },
  GPa: { aliases: ["gigapascal", "ギガパスカル"], name: { en: "gigapascal", ja: "ギガパスカル", es: "gigapascal", "pt-BR": "gigapascal", de: "Gigapascal", fr: "gigapascal" } },
  // 応力を N/mm² と書くのは JIS・欧州の機械設計の標準（値は MPa と同じ）。別表記に MPa は
  // 入れない——検索で MPa を打った人に別名の行が並ぶと、同じ値の単位が2つあるように見える。
  "N/mm²": { aliases: ["N/mm2", "N/mm^2", "ニュートン毎平方ミリメートル"], name: { en: "newton per square millimeter", ja: "ニュートン毎平方ミリメートル", es: "newton por milímetro cuadrado", "pt-BR": "newton por milímetro quadrado", de: "Newton pro Quadratmillimeter", fr: "newton par millimètre carré" } },
  // 独語圏では Kilopond(kp) という別名で呼ぶ。kp は接頭辞分解では解決できない（p 単体の単位が
  // 無い）ので、英字の別表記として自動登録される分だけ増える。
  kgf: { aliases: ["kp", "kilogramforce", "kilogram-force", "重量キログラム", "キログラム重"], name: { en: "kilogram-force", ja: "重量キログラム", es: "kilogramo-fuerza", "pt-BR": "quilograma-força", de: "Kilopond", fr: "kilogramme-force" } },
  "kgf/cm²": { aliases: ["kgf/cm2", "kgf/cm^2", "重量キログラム毎平方センチメートル"], name: { en: "kilogram-force per square centimeter", ja: "重量キログラム毎平方センチメートル", es: "kilogramo-fuerza por centímetro cuadrado", "pt-BR": "quilograma-força por centímetro quadrado", de: "Kilopond pro Quadratzentimeter", fr: "kilogramme-force par centimètre carré" } },
  bar: { aliases: ["bars", "バール"], name: { en: "bar", ja: "バール", es: "bar", "pt-BR": "bar", de: "Bar", fr: "bar" } },
  psi: { aliases: ["lbf/in²"], name: { en: "pound per square inch", ja: "重量ポンド毎平方インチ", es: "libra-fuerza por pulgada cuadrada", "pt-BR": "libra-força por polegada quadrada", de: "Pfund-Kraft pro Quadratzoll", fr: "livre-force par pouce carré" } },
  atm: { aliases: ["atmosphere", "気圧"], name: { en: "standard atmosphere", ja: "気圧", es: "atmósfera estándar", "pt-BR": "atmosfera padrão", de: "physikalische Atmosphäre", fr: "atmosphère normale" } },
  J: { aliases: ["joule", "joules", "ジュール"], name: { en: "joule", ja: "ジュール", es: "julio", "pt-BR": "joule", de: "Joule", fr: "joule" } },
  kJ: { aliases: ["kilojoule", "キロジュール"], name: { en: "kilojoule", ja: "キロジュール", es: "kilojulio", "pt-BR": "quilojoule", de: "Kilojoule", fr: "kilojoule" } },
  Wh: { aliases: ["watthour", "ワット時"], name: { en: "watt hour", ja: "ワット時", es: "vatio-hora", "pt-BR": "watt-hora", de: "Wattstunde", fr: "wattheure" } },
  BTU: { aliases: ["btu"], name: { en: "British thermal unit", ja: "英熱量", es: "unidad térmica británica (BTU)", "pt-BR": "unidade térmica britânica (BTU)", de: "britische thermische Einheit (BTU)", fr: "unité thermique britannique (BTU)" } },
  W: { aliases: ["watt", "watts", "ワット"], name: { en: "watt", ja: "ワット", es: "vatio", "pt-BR": "watt", de: "Watt", fr: "watt" } },
  kW: { aliases: ["kilowatt", "キロワット"], name: { en: "kilowatt", ja: "キロワット", es: "kilovatio", "pt-BR": "quilowatt", de: "Kilowatt", fr: "kilowatt" } },
  MW: { aliases: ["megawatt", "メガワット"], name: { en: "megawatt", ja: "メガワット", es: "megavatio", "pt-BR": "megawatt", de: "Megawatt", fr: "mégawatt" } },
  hp: { aliases: ["horsepower", "馬力"], name: { en: "horsepower", ja: "馬力", es: "caballo de fuerza (hp, imperial)", "pt-BR": "horsepower (hp)", de: "britische Horsepower (hp)", fr: "horsepower anglais (hp)" } },
  // 別表記に小文字（ps / cv）を入れてはいけない。ps は既にピコ秒として解決できるうえ、
  // UNIT_META の英字の別表記は BASE_UNITS へ自動登録されるため、ピコ秒を壊す。
  "km/L": { aliases: ["kmpl", "キロメートル毎リットル"], name: { en: "kilometer per liter", ja: "キロメートル毎リットル", es: "kilómetro por litro", "pt-BR": "quilômetro por litro", de: "Kilometer pro Liter", fr: "kilomètre par litre" } },
  mpg: { aliases: ["mi/gal", "milespergallon", "マイル毎ガロン"], name: { en: "mile per US gallon", ja: "マイル毎米ガロン", es: "milla por galón estadounidense", "pt-BR": "milha por galão americano", de: "Meile pro US-Gallone", fr: "mile par gallon américain" } },
  mpgUK: { aliases: ["mpgimp", "milesperimperialgallon"], name: { en: "mile per imperial gallon", ja: "マイル毎英ガロン", es: "milla por galón imperial", "pt-BR": "milha por galão imperial", de: "Meile pro britische Gallone", fr: "mile par gallon impérial" } },
  PS: { aliases: ["CV", "Pferdestärke", "cheval-vapeur", "メートル馬力", "仏馬力"], name: { en: "metric horsepower (PS / CV)", ja: "メートル馬力（PS・仏馬力CV）", es: "caballo de vapor (CV, métrico)", "pt-BR": "cavalo-vapor (cv, métrico)", de: "Pferdestärke (PS, metrisch)", fr: "cheval-vapeur (CV, métrique)" } },
  A: { aliases: ["amp", "ampere", "amps", "アンペア"], name: { en: "ampere", ja: "アンペア", es: "amperio", "pt-BR": "ampere", de: "Ampere", fr: "ampère" } },
  mA: { aliases: ["milliamp", "milliampere", "ミリアンペア"], name: { en: "milliampere", ja: "ミリアンペア", es: "miliamperio", "pt-BR": "miliampere", de: "Milliampere", fr: "milliampère" } },
  "µA": { aliases: ["uA", "microampere", "マイクロアンペア"], name: { en: "microampere", ja: "マイクロアンペア", es: "microamperio", "pt-BR": "microampere", de: "Mikroampere", fr: "microampère" } },
  V: { aliases: ["volt", "volts", "ボルト"], name: { en: "volt", ja: "ボルト", es: "voltio", "pt-BR": "volt", de: "Volt", fr: "volt" } },
  mV: { aliases: ["millivolt", "ミリボルト"], name: { en: "millivolt", ja: "ミリボルト", es: "milivoltio", "pt-BR": "milivolt", de: "Millivolt", fr: "millivolt" } },
  kV: { aliases: ["kilovolt", "キロボルト"], name: { en: "kilovolt", ja: "キロボルト", es: "kilovoltio", "pt-BR": "quilovolt", de: "Kilovolt", fr: "kilovolt" } },
  Hz: { aliases: ["hertz", "ヘルツ"], name: { en: "hertz", ja: "ヘルツ", es: "hercio", "pt-BR": "hertz", de: "Hertz", fr: "hertz" } },
  kHz: { aliases: ["kilohertz", "キロヘルツ"], name: { en: "kilohertz", ja: "キロヘルツ", es: "kilohercio", "pt-BR": "quilohertz", de: "Kilohertz", fr: "kilohertz" } },
  MHz: { aliases: ["megahertz", "メガヘルツ"], name: { en: "megahertz", ja: "メガヘルツ", es: "megahercio", "pt-BR": "megahertz", de: "Megahertz", fr: "mégahertz" } },
  rad: { aliases: ["radian", "radians", "ラジアン"], name: { en: "radian", ja: "ラジアン", es: "radián", "pt-BR": "radiano", de: "Radiant", fr: "radian" } },
  deg: { aliases: ["degree", "degrees", "度"], name: { en: "degree", ja: "度", es: "grado", "pt-BR": "grau", de: "Grad", fr: "degré" } },
  "°": { aliases: ["degree", "度"], name: { en: "degree", ja: "度", es: "grado", "pt-BR": "grau", de: "Grad", fr: "degré" } },
  "%": { aliases: ["percent", "パーセント"], name: { en: "percent", ja: "パーセント", es: "por ciento", "pt-BR": "por cento", de: "Prozent", fr: "pour cent" } },
  ppm: { aliases: ["partspermillion", "百万分率"], name: { en: "parts per million", ja: "百万分率", es: "partes por millón", "pt-BR": "partes por milhão", de: "Teile pro Million", fr: "parties par million" } },
  Gal: { aliases: ["gal(acceleration)"], name: { en: "gal", ja: "ガル", es: "gal", "pt-BR": "gal", de: "Gal", fr: "gal" } },
  mGal: { name: { en: "milligal", ja: "ミリガル", es: "miligal", "pt-BR": "miligal", de: "Milligal", fr: "milligal" } },
  "µGal": { aliases: ["uGal"], name: { en: "microgal", ja: "マイクロガル", es: "microgal", "pt-BR": "microgal", de: "Mikrogal", fr: "microgal" } },
  G: { aliases: ["g0"], name: { en: "standard gravity", ja: "標準重力", es: "gravedad estándar", "pt-BR": "gravidade padrão", de: "Normfallbeschleunigung", fr: "gravité normale" } },
  kine: { name: { en: "kine", ja: "カイン", es: "kine", "pt-BR": "kine", de: "Kine", fr: "kine" } },
  cal: { aliases: ["calorie", "calories", "カロリー"], name: { en: "calorie", ja: "カロリー", es: "caloría", "pt-BR": "caloria", de: "Kalorie", fr: "calorie" } },
  kcal: { aliases: ["kilocalorie", "kilocalories", "キロカロリー"], name: { en: "kilocalorie", ja: "キロカロリー", es: "kilocaloría", "pt-BR": "quilocaloria", de: "Kilokalorie", fr: "kilocalorie" } },
  eV: { aliases: ["electronvolt", "electron-volt", "電子ボルト"], name: { en: "electronvolt", ja: "電子ボルト", es: "electronvoltio", "pt-BR": "elétron-volt", de: "Elektronenvolt", fr: "électron-volt" } },
  bpm: { aliases: ["beatsperminute", "拍毎分"], name: { en: "beat per minute", ja: "心拍数", es: "latido por minuto", "pt-BR": "batimento por minuto", de: "Schlag pro Minute", fr: "battement par minute" } },
  rpm: { aliases: ["revolutionsperminute", "回転毎分"], name: { en: "revolution per minute", ja: "回転数", es: "revolución por minuto", "pt-BR": "rotação por minuto", de: "Umdrehung pro Minute", fr: "tour par minute" } },
  cup: { aliases: ["cups", "カップ"], name: { en: "cup (size set in Preferences)", ja: "カップ（実際の量は設定で切替）", es: "taza (tamaño configurable en Preferencias)", "pt-BR": "xícara (tamanho configurável em Preferências)", de: "Tasse (Größe unter Einstellungen einstellbar)", fr: "tasse (contenance réglable dans les Préférences)" } },
  tbsp: { aliases: ["tablespoon", "tablespoons", "大さじ"], name: { en: "tablespoon (size set in Preferences)", ja: "大さじ（実際の量は設定で切替）", es: "cucharada (tamaño configurable en Preferencias)", "pt-BR": "colher de sopa (tamanho configurável em Preferências)", de: "Esslöffel (Größe unter Einstellungen einstellbar)", fr: "cuillère à soupe (contenance réglable dans les Préférences)" } },
  tsp: { aliases: ["teaspoon", "teaspoons", "小さじ"], name: { en: "teaspoon (size set in Preferences)", ja: "小さじ（実際の量は設定で切替）", es: "cucharadita (tamaño configurable en Preferencias)", "pt-BR": "colher de chá (tamanho configurável em Preferências)", de: "Teelöffel (Größe unter Einstellungen einstellbar)", fr: "cuillère à café (contenance réglable dans les Préférences)" } },
  au: { aliases: ["AU", "astronomicalunit", "天文単位"], name: { en: "astronomical unit", ja: "天文単位", es: "unidad astronómica", "pt-BR": "unidade astronômica", de: "astronomische Einheit", fr: "unité astronomique" } },
  ly: { aliases: ["lightyear", "lightyears", "光年"], name: { en: "light year", ja: "光年", es: "año luz", "pt-BR": "ano-luz", de: "Lichtjahr", fr: "année-lumière" } },
  yr: { aliases: ["year", "years", "年"], name: { en: "year", ja: "年", es: "año", "pt-BR": "ano", de: "Jahr", fr: "année" } },
  mol: { aliases: ["mole", "moles", "モル"], name: { en: "mole", ja: "モル", es: "mol", "pt-BR": "mol", de: "Mol", fr: "mole" } },
  mmol: { aliases: ["millimole", "millimoles", "ミリモル"], name: { en: "millimole", ja: "ミリモル", es: "milimol", "pt-BR": "milimol", de: "Millimol", fr: "millimole" } },
  // 以下、単位チップが0件だった定数（密度・抵抗・電荷・静電容量・磁束・ばね定数・比熱・モル質量・
  // モルエネルギー・モル濃度・断面二次モーメント）のために追加した単位。
  "kg/m³": { aliases: ["kg/m3", "kg/m^3"], name: { en: "kilogram per cubic meter", ja: "キログラム毎立方メートル", es: "kilogramo por metro cúbico", "pt-BR": "quilograma por metro cúbico", de: "Kilogramm pro Kubikmeter", fr: "kilogramme par mètre cube" } },
  "g/cm³": { aliases: ["g/cm3", "g/cm^3"], name: { en: "gram per cubic centimeter", ja: "グラム毎立方センチメートル", es: "gramo por centímetro cúbico", "pt-BR": "grama por centímetro cúbico", de: "Gramm pro Kubikzentimeter", fr: "gramme par centimètre cube" } },
  "g/mL": { aliases: ["g/ml"], name: { en: "gram per milliliter", ja: "グラム毎ミリリットル", es: "gramo por mililitro", "pt-BR": "grama por mililitro", de: "Gramm pro Milliliter", fr: "gramme par millilitre" } },
  "g/L": { aliases: ["g/l"], name: { en: "gram per liter", ja: "グラム毎リットル", es: "gramo por litro", "pt-BR": "grama por litro", de: "Gramm pro Liter", fr: "gramme par litre" } },
  "g/m³": { aliases: ["g/m3", "g/m^3"], name: { en: "gram per cubic meter", ja: "グラム毎立方メートル", es: "gramo por metro cúbico", "pt-BR": "grama por metro cúbico", de: "Gramm pro Kubikmeter", fr: "gramme par mètre cube" } },
  "Ω": { aliases: ["Ohm"], name: { en: "ohm", ja: "オーム", es: "ohmio", "pt-BR": "ohm", de: "Ohm", fr: "ohm" } },
  "mΩ": { name: { en: "milliohm", ja: "ミリオーム", es: "miliohmio", "pt-BR": "miliohm", de: "Milliohm", fr: "milliohm" } },
  "kΩ": { name: { en: "kiloohm", ja: "キロオーム", es: "kilohmio", "pt-BR": "kilohm", de: "Kiloohm", fr: "kiloohm" } },
  "MΩ": { name: { en: "megaohm", ja: "メガオーム", es: "megaohmio", "pt-BR": "megaohm", de: "Megaohm", fr: "mégaohm" } },
  C: { aliases: ["coulomb", "coulombs", "クーロン"], name: { en: "coulomb", ja: "クーロン", es: "culombio", "pt-BR": "coulomb", de: "Coulomb", fr: "coulomb" } },
  mC: { aliases: ["millicoulomb", "ミリクーロン"], name: { en: "millicoulomb", ja: "ミリクーロン", es: "milicoulombio", "pt-BR": "milicoulomb", de: "Millicoulomb", fr: "millicoulomb" } },
  "µC": { aliases: ["uC", "microcoulomb", "マイクロクーロン"], name: { en: "microcoulomb", ja: "マイクロクーロン", es: "microcoulombio", "pt-BR": "microcoulomb", de: "Mikrocoulomb", fr: "microcoulomb" } },
  nC: { aliases: ["nanocoulomb", "ナノクーロン"], name: { en: "nanocoulomb", ja: "ナノクーロン", es: "nanocoulombio", "pt-BR": "nanocoulomb", de: "Nanocoulomb", fr: "nanocoulomb" } },
  pC: { aliases: ["picocoulomb", "ピコクーロン"], name: { en: "picocoulomb", ja: "ピコクーロン", es: "picocoulombio", "pt-BR": "picocoulomb", de: "Picocoulomb", fr: "picocoulomb" } },
  F: { aliases: ["farad", "farads", "ファラド"], name: { en: "farad", ja: "ファラド", es: "faradio", "pt-BR": "farad", de: "Farad", fr: "farad" } },
  mF: { aliases: ["millifarad", "ミリファラド"], name: { en: "millifarad", ja: "ミリファラド", es: "milifaradio", "pt-BR": "milifarad", de: "Millifarad", fr: "millifarad" } },
  "µF": { aliases: ["uF", "microfarad", "マイクロファラド"], name: { en: "microfarad", ja: "マイクロファラド", es: "microfaradio", "pt-BR": "microfarad", de: "Mikrofarad", fr: "microfarad" } },
  nF: { aliases: ["nanofarad", "ナノファラド"], name: { en: "nanofarad", ja: "ナノファラド", es: "nanofaradio", "pt-BR": "nanofarad", de: "Nanofarad", fr: "nanofarad" } },
  pF: { aliases: ["picofarad", "ピコファラド"], name: { en: "picofarad", ja: "ピコファラド", es: "picofaradio", "pt-BR": "picofarad", de: "Picofarad", fr: "picofarad" } },
  Wb: { aliases: ["weber", "webers", "ウェーバ"], name: { en: "weber", ja: "ウェーバ", es: "weber", "pt-BR": "weber", de: "Weber", fr: "weber" } },
  mWb: { aliases: ["milliweber", "ミリウェーバ"], name: { en: "milliweber", ja: "ミリウェーバ", es: "miliweber", "pt-BR": "miliweber", de: "Milliweber", fr: "milliweber" } },
  "µWb": { aliases: ["uWb", "microweber", "マイクロウェーバ"], name: { en: "microweber", ja: "マイクロウェーバ", es: "microweber", "pt-BR": "microweber", de: "Mikroweber", fr: "microweber" } },
  "N/m": { name: { en: "newton per meter", ja: "ニュートン毎メートル", es: "newton por metro", "pt-BR": "newton por metro", de: "Newton pro Meter", fr: "newton par mètre" } },
  "N/mm": { name: { en: "newton per millimeter", ja: "ニュートン毎ミリメートル", es: "newton por milímetro", "pt-BR": "newton por milímetro", de: "Newton pro Millimeter", fr: "newton par millimètre" } },
  "N/cm": { name: { en: "newton per centimeter", ja: "ニュートン毎センチメートル", es: "newton por centímetro", "pt-BR": "newton por centímetro", de: "Newton pro Zentimeter", fr: "newton par centimètre" } },
  "kN/m": { name: { en: "kilonewton per meter", ja: "キロニュートン毎メートル", es: "kilonewton por metro", "pt-BR": "quilonewton por metro", de: "Kilonewton pro Meter", fr: "kilonewton par mètre" } },
  "J/kg/K": { aliases: ["J/(kg*K)", "J/(kg·K)"], name: { en: "joule per kilogram-kelvin", ja: "ジュール毎キログラム毎ケルビン", es: "julio por kilogramo y kelvin", "pt-BR": "joule por quilograma-kelvin", de: "Joule pro Kilogramm und Kelvin", fr: "joule par kilogramme-kelvin" } },
  "kJ/kg/K": { aliases: ["kJ/(kg*K)", "kJ/(kg·K)"], name: { en: "kilojoule per kilogram-kelvin", ja: "キロジュール毎キログラム毎ケルビン", es: "kilojulio por kilogramo y kelvin", "pt-BR": "quilojoule por quilograma-kelvin", de: "Kilojoule pro Kilogramm und Kelvin", fr: "kilojoule par kilogramme-kelvin" } },
  "cal/g/K": { aliases: ["cal/(g*K)", "cal/(g·K)"], name: { en: "calorie per gram-kelvin", ja: "カロリー毎グラム毎ケルビン", es: "caloría por gramo y kelvin", "pt-BR": "caloria por grama-kelvin", de: "Kalorie pro Gramm und Kelvin", fr: "calorie par gramme-kelvin" } },
  "g/mol": { name: { en: "gram per mole", ja: "グラム毎モル", es: "gramo por mol", "pt-BR": "grama por mol", de: "Gramm pro Mol", fr: "gramme par mole" } },
  "kg/mol": { name: { en: "kilogram per mole", ja: "キログラム毎モル", es: "kilogramo por mol", "pt-BR": "quilograma por mol", de: "Kilogramm pro Mol", fr: "kilogramme par mole" } },
  "J/mol": { name: { en: "joule per mole", ja: "ジュール毎モル", es: "julio por mol", "pt-BR": "joule por mol", de: "Joule pro Mol", fr: "joule par mole" } },
  "kJ/mol": { name: { en: "kilojoule per mole", ja: "キロジュール毎モル", es: "kilojulio por mol", "pt-BR": "quilojoule por mol", de: "Kilojoule pro Mol", fr: "kilojoule par mole" } },
  "mol/m³": { aliases: ["mol/m3", "mol/m^3"], name: { en: "mole per cubic meter", ja: "モル毎立方メートル", es: "mol por metro cúbico", "pt-BR": "mol por metro cúbico", de: "Mol pro Kubikmeter", fr: "mole par mètre cube" } },
  "mol/L": { aliases: ["mol/l"], name: { en: "mole per liter", ja: "モル毎リットル", es: "mol por litro", "pt-BR": "mol por litro", de: "Mol pro Liter", fr: "mole par litre" } },
  "mmol/L": { aliases: ["mmol/l"], name: { en: "millimole per liter", ja: "ミリモル毎リットル", es: "milimol por litro", "pt-BR": "milimol por litro", de: "Millimol pro Liter", fr: "millimole par litre" } },
  "m⁴": { aliases: ["m4", "m^4"], name: { en: "meter to the fourth power", ja: "メートルの4乗", es: "metro a la cuarta potencia", "pt-BR": "metro à quarta potência", de: "Meter hoch vier", fr: "mètre à la puissance quatre" } },
  "mm⁴": { aliases: ["mm4", "mm^4"], name: { en: "millimeter to the fourth power", ja: "ミリメートルの4乗", es: "milímetro a la cuarta potencia", "pt-BR": "milímetro à quarta potência", de: "Millimeter hoch vier", fr: "millimètre à la puissance quatre" } },
  "cm⁴": { aliases: ["cm4", "cm^4"], name: { en: "centimeter to the fourth power", ja: "センチメートルの4乗", es: "centímetro a la cuarta potencia", "pt-BR": "centímetro à quarta potência", de: "Zentimeter hoch vier", fr: "centimètre à la puissance quatre" } },
  ksi: { aliases: ["kpsi"], name: { en: "kilopound per square inch", ja: "キロポンド毎平方インチ", es: "kilolibra por pulgada cuadrada", "pt-BR": "quilolibra por polegada quadrada", de: "Kilopound pro Quadratzoll", fr: "kilolivre par pouce carré" } },
  "Pa√m": { aliases: ["Pa*m^0.5", "Pa·m^0.5"], name: { en: "pascal root meter", ja: "パスカル・ルートメートル", es: "pascal raíz de metro", "pt-BR": "pascal raiz de metro", de: "Pascal Wurzel Meter", fr: "pascal racine de mètre" } },
  "MPa√m": { aliases: ["MPa*m^0.5", "MPa·m^0.5"], name: { en: "megapascal root meter", ja: "メガパスカル・ルートメートル", es: "megapascal raíz de metro", "pt-BR": "megapascal raiz de metro", de: "Megapascal Wurzel Meter", fr: "mégapascal racine de mètre" } },
  "ksi√in": { aliases: ["ksi*in^0.5", "ksi·in^0.5"], name: { en: "ksi root inch", ja: "キロポンド毎平方インチ・ルートインチ", es: "kilolibra por pulgada cuadrada raíz de pulgada", "pt-BR": "quilolibra por polegada quadrada raiz de polegada", de: "ksi Wurzel Zoll", fr: "ksi racine de pouce" } },
  "in⁴": { aliases: ["in4", "in^4"], name: { en: "inch to the fourth power", ja: "インチの4乗", es: "pulgada a la cuarta potencia", "pt-BR": "polegada à quarta potência", de: "Zoll hoch vier", fr: "pouce à la puissance quatre" } },
};

export const UNIT_GROUPS: UnitGroup[] = BASE_UNIT_GROUPS.map((group) => ({
  ...group,
  units: group.units.map((unitOption) => ({ ...unitOption, ...UNIT_META[unitOption.symbol] })),
}));

/** 記号・別表記のどちらからでも登録済み単位を引く。 */
export function findRegisteredUnit(input: string): { group: UnitGroup; unit: UnitOption; matchedAlias?: string } | undefined {
  const source = input.trim();
  if (!source) return undefined;
  for (const group of UNIT_GROUPS) {
    const exact = group.units.find((unitOption) => unitOption.symbol === source);
    if (exact) return { group, unit: exact };
  }
  const lowered = source.toLowerCase();
  for (const group of UNIT_GROUPS) {
    for (const unitOption of group.units) {
      const matchedAlias = unitOption.aliases?.find((alias) => alias.toLowerCase() === lowered);
      if (matchedAlias) return { group, unit: unitOption, matchedAlias };
    }
  }
  return undefined;
}

/** 単位の別表記を正式な記号へ寄せる。未知の入力はそのまま返す。 */
export function canonicalUnitSymbol(input: string): string {
  const source = input.trim();
  const found = findRegisteredUnit(source);
  return found ? found.unit.symbol : source;
}

/** 候補一覧に使う検索用テキスト。記号・読み・別表記・カテゴリ名をまとめる。 */
export function unitSearchText(group: UnitGroup, unitOption: UnitOption): string {
  const localizedNames = APP_LANGUAGES.map((language) => unitOption.name?.[language]);
  return [group.id, group.label, unitOption.symbol, unitOption.label, ...localizedNames, ...(unitOption.aliases ?? [])].filter(Boolean).join(" ").toLowerCase();
}

const multiplyDimensions = (left: Dimension, right: Dimension): Dimension =>
  left.map((value, index) => value + right[index]) as Dimension;

const divideDimensions = (left: Dimension, right: Dimension): Dimension =>
  left.map((value, index) => value - right[index]) as Dimension;

export const isDimensionless = (dimension: Dimension) => dimension.every((value) => value === 0);

const powerDimension = (dimension: Dimension, power: number): Dimension =>
  dimension.map((value) => value * power) as Dimension;

const sameDimension = (left: Dimension, right: Dimension) =>
  left.every((value, index) => value === right[index]);

/**
 * 次元の指数は**0.5刻みまで**許す。破壊靭性（MPa·√m）のように平方根の付く単位を表すためで、
 * 0.5 は2進数でちょうど表せるので `sameDimension` の厳密な比較が誤差で狂わない。1/3 乗のような
 * 指数まで許すと、足し引きのたびに次元の一致判定が浮動小数点の誤差で外れうるので広げないこと。
 */
const isHalfIntegerDimension = (dimension: Dimension) =>
  dimension.every((value) => Number.isInteger(value * 2));

const unit = (scale: number, dimension: Dimension, offset?: number): UnitDefinition => ({ scale, dimension, offset });
const multipliedUnit = (left: UnitDefinition, right: UnitDefinition): UnitDefinition =>
  unit(left.scale * right.scale, multiplyDimensions(left.dimension, right.dimension));
const dividedUnit = (left: UnitDefinition, right: UnitDefinition): UnitDefinition =>
  unit(left.scale / right.scale, divideDimensions(left.dimension, right.dimension));

const BASE_UNITS: Record<string, UnitDefinition> = {
  m: unit(1, DIMENSIONS.length),
  kg: unit(1, DIMENSIONS.mass),
  g: unit(1e-3, DIMENSIONS.mass),
  s: unit(1, DIMENSIONS.time),
  A: unit(1, DIMENSIONS.current),
  K: unit(1, DIMENSIONS.temperature),
  mol: unit(1, DIMENSIONS.amount),
  cd: unit(1, DIMENSIONS.luminousIntensity),
  rad: unit(1, ZERO),
  sr: unit(1, ZERO),
  deg: unit(Math.PI / 180, ZERO),
  "°": unit(Math.PI / 180, ZERO),
  "%": unit(1e-2, ZERO),
  ppm: unit(1e-6, ZERO),
  min: unit(60, DIMENSIONS.time),
  h: unit(3600, DIMENSIONS.time),
  d: unit(86400, DIMENSIONS.time),
  L: unit(1e-3, [3, 0, 0, 0, 0, 0, 0]),
  l: unit(1e-3, [3, 0, 0, 0, 0, 0, 0]),
  t: unit(1e3, DIMENSIONS.mass),
  bar: unit(1e5, [-1, 1, -2, 0, 0, 0, 0]),
  Wh: unit(3600, [2, 1, -2, 0, 0, 0, 0]),
  in: unit(0.0254, DIMENSIONS.length),
  ft: unit(0.3048, DIMENSIONS.length),
  yd: unit(0.9144, DIMENSIONS.length),
  mi: unit(1609.344, DIMENSIONS.length),
  acre: unit(4046.8564224, [2, 0, 0, 0, 0, 0, 0]),
  gal: unit(0.003785411784, [3, 0, 0, 0, 0, 0, 0]),
  qt: unit(0.000946352946, [3, 0, 0, 0, 0, 0, 0]),
  pt: unit(0.000473176473, [3, 0, 0, 0, 0, 0, 0]),
  lb: unit(0.45359237, DIMENSIONS.mass),
  oz: unit(0.028349523125, DIMENSIONS.mass),
  st: unit(6.35029318, DIMENSIONS.mass),
  mph: unit(0.44704, [1, 0, -1, 0, 0, 0, 0]),
  kt: unit(0.514444444, [1, 0, -1, 0, 0, 0, 0]),
  kine: unit(1e-2, [1, 0, -1, 0, 0, 0, 0]),
  psi: unit(6894.757293168, [-1, 1, -2, 0, 0, 0, 0]),
  // 1000 psi。接頭辞分解では k + si にしかならず解決できないので、記号として持つ。
  ksi: unit(6894757.293168, [-1, 1, -2, 0, 0, 0, 0]),
  atm: unit(101325, [-1, 1, -2, 0, 0, 0, 0]),
  BTU: unit(1055.05585262, [2, 1, -2, 0, 0, 0, 0]),
  hp: unit(745.699871582, [2, 1, -3, 0, 0, 0, 0]),
  // メートル馬力（75 kgf·m/s = 75 × 9.80665 W）。独語圏の PS・仏語圏の CV は同じ値で、
  // 英馬力 hp(745.6999W) とは1.4%ずれる。**完全一致を先に見る解決順のおかげで、
  // これまで P(ペタ)+S(ジーメンス) として 1e15 S に解決されていた "PS" が馬力になる**
  // （ペタジーメンスを意図して打つ利用者はいないので、この上書きは意図どおり）。
  // 小文字の ps は p(ピコ)+s でピコ秒として既に解決できるので、別表記に小文字を足してはいけない。
  PS: unit(735.49875, [2, 1, -3, 0, 0, 0, 0]),
  CV: unit(735.49875, [2, 1, -3, 0, 0, 0, 0]),
  // 重量キログラム（1kgf = 9.80665 N）。日本の油圧・空圧の圧力計と車のカタログ、独語圏の
  // Kilopond(kp) がまだこの単位で書かれている。**完全一致が接頭辞分解より先**なので、
  // "kgf" が k(キロ)+gf として誤解決される心配は無い（そもそも gf は登録していない）。
  kgf: unit(9.80665, [1, 1, -2, 0, 0, 0, 0]),
  // 燃費。米国ガロン(3.785411784L)と英ガロン(4.54609L)で**同じ "mpg" が20%違う**ため、
  // 記号を分ける。値は割り算のまま書いて、どのガロンで割ったのかをコードから読めるようにする。
  mpg: unit(1609.344 / 0.003785411784, [-2, 0, 0, 0, 0, 0, 0]),
  mpgUK: unit(1609.344 / 0.00454609, [-2, 0, 0, 0, 0, 0, 0]),
  Gal: unit(1e-2, [1, 0, -2, 0, 0, 0, 0]),
  mGal: unit(1e-5, [1, 0, -2, 0, 0, 0, 0]),
  "µGal": unit(1e-8, [1, 0, -2, 0, 0, 0, 0]),
  G: unit(9.80665, [1, 0, -2, 0, 0, 0, 0]),
  g0: unit(9.80665, [1, 0, -2, 0, 0, 0, 0]),
  "°C": unit(1, DIMENSIONS.temperature, 273.15),
  "°F": unit(5 / 9, DIMENSIONS.temperature, 255.3722222222222),
  cal: unit(4.184, [2, 1, -2, 0, 0, 0, 0]),
  bpm: unit(1 / 60, [0, 0, -1, 0, 0, 0, 0]),
  rpm: unit(1 / 60, [0, 0, -1, 0, 0, 0, 0]),
  au: unit(1.495978707e11, DIMENSIONS.length),
  ly: unit(9.4607304725808e15, DIMENSIONS.length),
  yr: unit(31557600, DIMENSIONS.time),
  eV: unit(1.602176634e-19, [2, 1, -2, 0, 0, 0, 0]),
};

BASE_UNITS.Hz = unit(1, [0, 0, -1, 0, 0, 0, 0]);
BASE_UNITS.N = unit(1, [1, 1, -2, 0, 0, 0, 0]);
BASE_UNITS.Pa = unit(1, [-1, 1, -2, 0, 0, 0, 0]);
BASE_UNITS.J = unit(1, [2, 1, -2, 0, 0, 0, 0]);
BASE_UNITS.W = unit(1, [2, 1, -3, 0, 0, 0, 0]);
BASE_UNITS.C = unit(1, [0, 0, 1, 1, 0, 0, 0]);
BASE_UNITS.V = unit(1, [2, 1, -3, -1, 0, 0, 0]);
BASE_UNITS.Ohm = unit(1, [2, 1, -3, -2, 0, 0, 0]);
BASE_UNITS["Ω"] = BASE_UNITS.Ohm;
BASE_UNITS.S = unit(1, [-2, -1, 3, 2, 0, 0, 0]);
BASE_UNITS.F = unit(1, [-2, -1, 4, 2, 0, 0, 0]);
BASE_UNITS.Wb = unit(1, [2, 1, -2, -1, 0, 0, 0]);
BASE_UNITS.T = unit(1, [0, 1, -2, -1, 0, 0, 0]);
BASE_UNITS.H = unit(1, [2, 1, -2, -2, 0, 0, 0]);
BASE_UNITS.lm = unit(1, DIMENSIONS.luminousIntensity);
BASE_UNITS.lx = unit(1, [-2, 0, 0, 0, 0, 0, 1]);
BASE_UNITS.Bq = BASE_UNITS.Hz;
BASE_UNITS.Gy = unit(1, [2, 0, -2, 0, 0, 0, 0]);
BASE_UNITS.Sv = BASE_UNITS.Gy;

const PREFIXES: Array<[string, number]> = [
  ["da", 1e1],
  ["Y", 1e24],
  ["Z", 1e21],
  ["E", 1e18],
  ["P", 1e15],
  ["T", 1e12],
  ["G", 1e9],
  ["M", 1e6],
  ["k", 1e3],
  ["h", 1e2],
  ["d", 1e-1],
  ["c", 1e-2],
  ["m", 1e-3],
  ["u", 1e-6],
  ["µ", 1e-6],
  ["μ", 1e-6],
  ["n", 1e-9],
  ["p", 1e-12],
  ["f", 1e-15],
  ["a", 1e-18],
  ["z", 1e-21],
  ["y", 1e-24],
];

const SUPERSCRIPTS: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁻": "-",
};

const toSuperscript = (value: number) =>
  String(value)
    .replace(/-/g, "⁻")
    .replace(/0/g, "⁰")
    .replace(/1/g, "¹")
    .replace(/2/g, "²")
    .replace(/3/g, "³")
    .replace(/4/g, "⁴")
    .replace(/5/g, "⁵")
    .replace(/6/g, "⁶")
    .replace(/7/g, "⁷")
    .replace(/8/g, "⁸")
    .replace(/9/g, "⁹");

const normalize = (input: string) =>
  input
    .trim()
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/[−–]/g, "-")
    .replace(/\s+/g, " ")
    // 上付き数字は「べき乗」なので `^` を補う。ASCIIの桁だけに直すと連結されてしまい、
    // 10⁸ が 108・1.72×10⁻⁸ が 9.2・2⁻³ が -1 と**エラーにならないまま別の値**になる
    // （単位サフィックス側は m2 でも m^2 でも通るので、桁だけの書き換えでも表に出なかった）。
    // 連なり（⁻⁸ や ¹²）は1つの指数としてまとめる。
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (run) => `^${[...run].map((character) => SUPERSCRIPTS[character]).join("")}`);

// 有効数字の推定（lib/significant-figures.ts）は式の数値リテラルを自前で走査するので、
// トークナイザと**同じ前処理を通す**必要がある。上付き数字を `^n` へ直す前の文字列を
// 走査すると `10⁸` の 8 を指数ではなく桁として数えてしまう（`unitSuffixEnd` を
// 唯一の情報源にしているのと同じ理由）。
export { normalize as normalizeExpression };

export type MeasuringStandard = "us" | "jis" | "metric" | "au";

export const MEASURING_STANDARDS: readonly MeasuringStandard[] = ["us", "jis", "metric", "au"];

/** 保存済みの設定値の復元に使う。未知の文字列を黙って通すと、cup が解決できない状態になる。 */
export function isMeasuringStandard(value: unknown): value is MeasuringStandard {
  return typeof value === "string" && (MEASURING_STANDARDS as readonly string[]).includes(value);
}

/**
 * カップ・大さじ・小さじの実際の量。**同じ「cup」でも規格ごとに値が違う**ので設定でまとめて切り替える。
 * metric（カップ250mL・大さじ15mL）は英国・NZ・カナダなど、メートル法圏の計量の標準。
 * au だけ大さじが20mLで、これはオーストラリア固有（他のメートル法圏は15mL）。
 * この差は3分の1あり、ベーキングパウダーのような分量では結果が変わる。
 */
const MEASURING_STANDARD_VALUES: Record<MeasuringStandard, { cup: number; tbsp: number; tsp: number }> = {
  us: { cup: 2.365882365e-4, tbsp: 1.478676478125e-5, tsp: 4.92892159375e-6 },
  jis: { cup: 2e-4, tbsp: 1.5e-5, tsp: 5e-6 },
  metric: { cup: 2.5e-4, tbsp: 1.5e-5, tsp: 5e-6 },
  au: { cup: 2.5e-4, tbsp: 2e-5, tsp: 5e-6 },
};

let measuringStandard: MeasuringStandard = "us";

export function setMeasuringStandard(standard: MeasuringStandard) {
  measuringStandard = standard;
}

export function getMeasuringStandard(): MeasuringStandard {
  return measuringStandard;
}

// cup/tbsp/tsp（と別表記）は measuringStandard に応じて値が変わるため、BASE_UNITS には固定値を持たせずここで解決する。
const DYNAMIC_VOLUME_ALIASES: Record<string, "cup" | "tbsp" | "tsp"> = {
  cup: "cup",
  cups: "cup",
  tbsp: "tbsp",
  tablespoon: "tbsp",
  tablespoons: "tbsp",
  tsp: "tsp",
  teaspoon: "tsp",
  teaspoons: "tsp",
};

export type CustomUnitRegistration = { symbol: string; scale: number; offset?: number; dimension: Dimension };

// ユーザー定義単位。組み込みと同じ UnitDefinition の形で持ち、resolveUnitSymbol の**最後**に引く。
// 最後に引くことが最重要の不変条件で、これにより「今日すでに解決できている記号」の解決結果は
// ユーザーが何を登録しても一切変わらない（完全一致 → SI接頭辞分解 の順序を保ったまま、
// どちらでも解決できなかった場合の受け皿としてだけ働く）。
//
// 宣言をこの位置（別表記の自動登録ループより前）に置くのは意図的。あのループは中で
// resolveUnitSymbol を呼ぶので、宣言が後ろにあると初期化前アクセス（TDZ）になり
// ReferenceError がループの catch に飲まれて、別表記が黙って登録されなくなる。
let customUnits: Record<string, UnitDefinition> = {};

// UNIT_META の英字の別表記（sec, hour, millisecond など）を、計算にも使える表記として自動登録する。
// ms のように接頭辞から導かれる単位も resolveUnitSymbol で解決してから登録する。
// 日本語の読みなど計算式に入力できない別表記はここでは対象外にする。
const ALIAS_SYMBOL_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/;
Object.entries(UNIT_META).forEach(([symbol, meta]) => {
  if (!meta.aliases || DYNAMIC_VOLUME_ALIASES[symbol]) return;
  let base: UnitDefinition;
  try {
    base = resolveUnitSymbol(symbol);
  } catch {
    return;
  }
  meta.aliases.forEach((alias) => {
    if (!ALIAS_SYMBOL_PATTERN.test(alias) || BASE_UNITS[alias]) return;
    BASE_UNITS[alias] = base;
  });
});

export function setCustomUnits(definitions: CustomUnitRegistration[]) {
  const next: Record<string, UnitDefinition> = {};
  definitions.forEach((definition) => {
    // offsetが0のときはundefinedにする。parseUnitはoffsetを持つ単位を「摂氏・華氏のように
    // 単独でしか使えない単位」として扱うため、0を入れると倍率だけの単位まで複合単位に
    // 使えなくなる（例: 自作の長さ単位を "shaku/s" と書けなくなる）。
    next[definition.symbol] = unit(definition.scale, definition.dimension, definition.offset || undefined);
  });
  customUnits = next;
}

// 組み込みの解決順（動的な計量カップ → BASE_UNITSの完全一致 → SI接頭辞分解）だけで引く。
// ユーザー定義単位は見ない。登録時の衝突判定（isBuiltInUnitSymbol）と実際の解決で
// 同じ関数を通すことで、「登録できたのに解決されない」記号が生まれないようにしている。
function resolveBuiltInUnitSymbol(symbol: string): UnitDefinition | undefined {
  const dynamicKey = DYNAMIC_VOLUME_ALIASES[symbol];
  if (dynamicKey) return unit(MEASURING_STANDARD_VALUES[measuringStandard][dynamicKey], [3, 0, 0, 0, 0, 0, 0]);

  if (BASE_UNITS[symbol]) return BASE_UNITS[symbol];

  for (const [prefix, scale] of PREFIXES) {
    if (symbol.startsWith(prefix) && symbol.length > prefix.length) {
      const baseSymbol = symbol.slice(prefix.length);
      const base = BASE_UNITS[baseSymbol];
      if (base && baseSymbol !== "kg" && base.offset === undefined) return unit(base.scale * scale, base.dimension);
    }
  }

  return undefined;
}

// その記号が組み込みだけで解決できるか。ユーザー定義単位の登録時に「その記号は既に使われている」と
// 弾くために使う。弾かずに上書きを許すと、例えば "dm"（デシメートル）を自作単位にした瞬間に
// 既存の式の意味が変わる。
export function isBuiltInUnitSymbol(symbol: string): boolean {
  return resolveBuiltInUnitSymbol(symbol) !== undefined;
}

// その記号が「今この端末で単位として解決される」か。組み込み（接頭辞分解を含む）に加えて
// ユーザー定義単位も見る。**グローバル定数の名前が単位記号と衝突していないか**を判定するための
// もので、衝突を許すと同じ `W` が「裸で書けばその定数・数値の直後ならワット」という、式の
// 見た目からは区別できない2つの意味を持つ（識別子の解決が単位より先なので、エラーにもならない）。
//
// **計算ノートのローカル定数はこれで弾かないこと。** あちらは1つのノートの中だけで効く名前で、
// 数式の記号（キャパシタンスの `C`・巻数の `N`）をそのまま使えることが設計上の要点になっている。
export function isResolvableUnitSymbol(symbol: string): boolean {
  return resolveBuiltInUnitSymbol(symbol) !== undefined || customUnits[symbol] !== undefined;
}

function resolveUnitSymbol(symbol: string): UnitDefinition {
  const builtIn = resolveBuiltInUnitSymbol(symbol);
  if (builtIn) return builtIn;

  const custom = customUnits[symbol];
  if (custom) return custom;

  throw new UnitError("unsupportedUnit", { symbol });
}

export function parseUnit(input: string): UnitDefinition {
  // `MPa√m` のように区切りを書かずに続く √ は、掛け算の区切りを補ってから因子へ分ける。
  const source = normalize(input).replace(/\*/g, "·").replace(/([^·/])√/g, "$1·√");
  // "無次元"はformatQuantity/formatDimensionが返す無次元ラベルの日本語文言、"dimensionless"は
  // その英語文言。どちらを単位欄に貼り戻しても空単位として解釈できるよう両方を受け付ける。
  if (!source || source === "1" || source === "無次元" || source.toLowerCase() === "dimensionless") return unit(1, ZERO);

  let result = unit(1, ZERO);
  let operation: "multiply" | "divide" = "multiply";
  const factors = source.split(/([/·])/).filter(Boolean);

  for (const factor of factors) {
    if (factor === "·") {
      operation = "multiply";
      continue;
    }
    if (factor === "/") {
      operation = "divide";
      continue;
    }

    // `√m` は m^0.5。指数は `m^0.5`・`m^-1.5` のように0.5刻みの小数も受ける（`m0.5` のように
    // `^` を省いた小数は受けない。数字だけの指数は従来どおり `m2` でも通る）。
    const match = factor.match(/^(√)?([A-Za-zΩµμ%°]+)(?:\^(-?\d+(?:\.5)?)|(-?\d+))?$/);
    if (!match) throw new UnitError("unparsableUnitFormat", { input });
    const [, root, symbol, rawDecimalPower, rawPower] = match;
    const written = rawDecimalPower ?? rawPower;
    const power = (written ? Number(written) : 1) * (root ? 0.5 : 1);
    if (root && written) throw new UnitError("unparsableUnitFormat", { input });
    const resolved = resolveUnitSymbol(symbol);
    if (resolved.offset !== undefined && (power !== 1 || factors.length !== 1)) throw new UnitError("temperatureUnitStandalone");
    if (resolved.offset !== undefined) {
      result = resolved;
      continue;
    }
    const powered = unit(resolved.scale ** power, powerDimension(resolved.dimension, power), resolved.offset);
    result = operation === "multiply" ? multipliedUnit(result, powered) : dividedUnit(result, powered);
  }

  return result;
}

export function getUnitRegistration(input: string): UnitRegistration {
  const source = input.trim();
  if (!source) return { status: "unknown" };
  const found = findRegisteredUnit(source);
  if (found) return { status: "registered", group: found.group, unit: found.unit, canonical: found.unit.symbol, matchedAlias: found.matchedAlias };
  try {
    parseUnit(source);
    return { status: "supported" };
  } catch {
    return { status: "unknown" };
  }
}

/**
 * 階乗の上限。171! は倍精度で Infinity になるので、そこまで来たら専用のエラーで止める
 * （`quantity` の「有限の数値を入力してください」だと、何が起きたのか分からない）。
 */
const FACTORIAL_LIMIT = 170;

/**
 * 階乗。**単位の付いた量には使えない**——`5m!` に意味を与えられないため（次元は掛け算で増えるので
 * 階乗の結果の次元が定まらない）。0以上の整数だけを受ける。
 */
function factorial(value: Quantity): Quantity {
  if (!isDimensionless(value.dimension)) throw new UnitError("factorialNotDimensionless");
  const n = value.siValue;
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) throw new UnitError("factorialNotWholeNumber");
  if (n > FACTORIAL_LIMIT) throw new UnitError("factorialTooLarge");
  let result = 1;
  for (let index = 2; index <= n; index += 1) result *= index;
  return quantity(result);
}

function quantity(value: number, dimension: Dimension = ZERO): Quantity {
  if (!Number.isFinite(value)) throw new UnitError("nonFiniteNumber");
  return { siValue: value, dimension: [...dimension] as Dimension };
}

/**
 * 次元不一致のエラーに「どの量とどの量か」を添えるための説明。単位グループ（長さ・質量…）に
 * 一致すればその id を、無次元なら "dimensionless" を返す。表示名への変換は表示側
 * （lib/unit-errors.ts → lib/unit-group-names.ts）が現在の言語で行うので、ここでは
 * 言語に依存しない id と SI 基本単位の表記（m, kg, m/s²…）だけを返す。
 * 角度・割合のような無次元グループは「無次元」として一括で扱う（`3m + 2` の 2 を
 * 「角度」と呼ぶのは誤りなので、次元ゼロのグループ名は使わない）。
 */
export function describeDimension(dimension: Dimension): { group: string; label: string } {
  if (isDimensionless(dimension)) return { group: "dimensionless", label: "1" };
  const group = UNIT_GROUPS.find((candidate) => sameDimension(candidate.dimension, dimension));
  return { group: group?.id ?? "", label: formatDimension(dimension) };
}

function dimensionMismatchParams(left: Quantity, right: Quantity) {
  const leftInfo = describeDimension(left.dimension);
  const rightInfo = describeDimension(right.dimension);
  return { leftGroup: leftInfo.group, leftDimension: leftInfo.label, rightGroup: rightInfo.group, rightDimension: rightInfo.label };
}

function add(left: Quantity, right: Quantity): Quantity {
  if (!sameDimension(left.dimension, right.dimension)) {
    throw new UnitError("dimensionMismatchAddSubtract", dimensionMismatchParams(left, right));
  }
  return quantity(left.siValue + right.siValue, left.dimension);
}

function subtract(left: Quantity, right: Quantity): Quantity {
  if (!sameDimension(left.dimension, right.dimension)) {
    throw new UnitError("dimensionMismatchAddSubtract", dimensionMismatchParams(left, right));
  }
  return quantity(left.siValue - right.siValue, left.dimension);
}

function multiply(left: Quantity, right: Quantity): Quantity {
  return quantity(left.siValue * right.siValue, multiplyDimensions(left.dimension, right.dimension));
}

function divide(left: Quantity, right: Quantity): Quantity {
  if (right.siValue === 0) throw new UnitError("divideByZero");
  return quantity(left.siValue / right.siValue, divideDimensions(left.dimension, right.dimension));
}

function exponentiate(base: Quantity, exponent: Quantity): Quantity {
  if (!isDimensionless(exponent.dimension)) throw new UnitError("exponentMustBeDimensionless");
  if (!Number.isFinite(exponent.siValue)) throw new UnitError("exponentMustBeFinite");
  if (base.siValue < 0 && !Number.isInteger(exponent.siValue)) throw new UnitError("negativeBaseRequiresIntegerExponent");
  const dimension = powerDimension(base.dimension, exponent.siValue);
  // 単位付きの値の指数は、結果の次元が0.5刻みに収まるときだけ通す（`(4m)^0.5` → 2·√m）。
  if (!isDimensionless(base.dimension) && !isHalfIntegerDimension(dimension)) {
    throw new UnitError("unitValueRequiresIntegerExponent");
  }
  return quantity(base.siValue ** exponent.siValue, dimension);
}

function squareRoot(input: Quantity): Quantity {
  if (input.siValue < 0) throw new UnitError("negativeSquareRoot");
  const dimension = input.dimension.map((power) => power / 2) as Dimension;
  // 奇数乗の次元も平方根を取れる（`sqrt(π*2mm)` → √m）。ただし √(√m) のように0.5刻みから
  // 外れる次元は表せないので弾く。
  if (!isHalfIntegerDimension(dimension)) throw new UnitError("squareRootRequiresEvenDimension");
  return quantity(Math.sqrt(input.siValue), dimension);
}

function applyMathFunction(name: string, input: Quantity): Quantity {
  if (name === "sqrt") return squareRoot(input);
  if (!isDimensionless(input.dimension)) throw new UnitError("functionArgMustBeDimensionless", { name });
  if (["asin", "acos"].includes(name) && (input.siValue < -1 || input.siValue > 1)) {
    throw new UnitError("functionArgOutOfRange", { name });
  }
  if (["ln", "log", "log2"].includes(name) && input.siValue <= 0) {
    throw new UnitError("functionArgMustBePositive", { name });
  }
  const functions: Record<string, (value: number) => number> = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    asin: Math.asin, acos: Math.acos, atan: Math.atan,
    ln: Math.log, log: Math.log10, log2: Math.log2,
  };
  const evaluator = functions[name];
  if (!evaluator) throw new UnitError("unsupportedFunction", { name });
  const result = evaluator(input.siValue);
  // sin/cos/tanはMath.PIが円周率の近似値であることに起因して、本来0になるべき角度
  // （2π・π/2の整数倍など）でも1e-16程度の浮動小数点誤差が残る（例: sin(2π)が
  // -2.449...e-16と表示され、0に見えない）。値域[-1,1]に対して無視できるほど
  // 小さい値は誤差とみなしてちょうど0にそろえる。
  if (TRIG_FUNCTION_NAMES.has(name) && Math.abs(result) < TRIG_ZERO_EPSILON) return quantity(0);
  return quantity(result);
}

const TRIG_FUNCTION_NAMES = new Set(["sin", "cos", "tan"]);
const TRIG_ZERO_EPSILON = 1e-10;

export function isUnitStart(character: string | undefined) {
  return Boolean(character && /[A-Za-zΩµμ%°]/.test(character));
}

// 上付き数字（²）や別綴りの演算子（· × ÷）は normalize() が ^n・*・/ へ書き換えるため
// トークナイザ側では現れないが、この関数は生の入力文字列（lib/unit-input.ts の解析）からも
// 呼ぶので、それらの表記もここで受け付ける。受け付けないと "3N·m" の N までしか読まず、
// 評価器は N·m を1つの単位として計算しているのに単位チップが m だけを差し替えて "3N·J" になる。
const UNIT_SUFFIX_BODY_PATTERN = /[A-Za-zΩµμ%°0-9^*/×·÷⁰¹²³⁴⁵⁶⁷⁸⁹⁻√.]/;
const UNIT_SUFFIX_SEPARATOR_PATTERN = /[*/×·÷]/;

/**
 * 数値の直後に続く単位サフィックス（例: "3m/s^2" の "m/s^2"）の終端を返す。
 * `*` `/` は次が単位の始まりのときだけ取り込むので、"2m*3" は "m" までで止まる。
 * 数値直後は識別子より単位解決が先に評価されるという規則の唯一の情報源。表示側が
 * 独自に語を切ると、定数名と同じ綴りの単位（例: 定数 m がある式の "3m/s^2"）で
 * 解釈がずれる。
 */
export function unitSuffixEnd(source: string, start: number): number {
  let index = start;
  while (UNIT_SUFFIX_BODY_PATTERN.test(source[index] ?? "")) {
    const current = source[index];
    const next = source[index + 1];
    // √ は直後が単位の文字のときだけ単位の一部（`MPa√m`）。`√(` や `√2` は平方根の演算子として残す。
    if (current === "√" && !isUnitStart(next)) break;
    if (UNIT_SUFFIX_SEPARATOR_PATTERN.test(current) && !isUnitStart(next) && !(next === "√" && isUnitStart(source[index + 2]))) break;
    // 小数点は `m^0.5` の指数の中だけ（直前が数字・直後が数字）。`2m.` のような書きかけは取り込まない。
    if (current === "." && !(/[0-9]/.test(source[index - 1] ?? "") && /[0-9]/.test(next ?? ""))) break;
    index += 1;
  }
  return index;
}

/**
 * 直前に確定したトークンが `^` か（＝これから読む数値が指数の位置にあるか）。
 * 単項の符号は読み飛ばす（10^-8 は `^` `-` `8` の並びになるため）。符号を跨いでも
 * 誤検出しないのは、指数でない引き算には必ず量が挟まるから（2^3 - 8m の 8m の手前は 3）。
 */
function isExponentPosition(tokens: readonly Token[]): boolean {
  let index = tokens.length - 1;
  while (index >= 0) {
    const token = tokens[index];
    if (token.type !== "operator") return false;
    if (token.value === "+" || token.value === "-") {
      index -= 1;
      continue;
    }
    return token.value === "^";
  }
  return false;
}

function tokenize(input: string, knownIdentifiers: ReadonlySet<string> = new Set()): Token[] {
  const tokens: Token[] = [];
  const source = normalize(input);
  let index = 0;

  while (index < source.length) {
    const current = source[index];
    if (/\s/.test(current)) {
      index += 1;
      continue;
    }

    if (/[+\-*/^!]/.test(current)) {
      tokens.push({ type: "operator", value: current as "+" | "-" | "*" | "/" | "^" | "!" });
      index += 1;
      continue;
    }
    if (current === "(") {
      tokens.push({ type: "leftParen" });
      index += 1;
      continue;
    }
    if (current === ")") {
      tokens.push({ type: "rightParen" });
      index += 1;
      continue;
    }
    if (current === ",") {
      tokens.push({ type: "comma" });
      index += 1;
      continue;
    }

    const numberMatch = source.slice(index).match(NUMBER_TOKEN_PATTERN);
    if (numberMatch) {
      const numericValue = Number(numberMatch[0]);
      index += numberMatch[0].length;

      const whitespaceStart = index;
      while (/\s/.test(source[index] ?? "")) index += 1;
      if (isUnitStart(source[index])) {
        const unitStart = index;
        index = unitSuffixEnd(source, index);
        const unitText = source.slice(unitStart, index);
        const parsed = parseUnit(unitText);
        // 指数の位置に来た数値は「単位付きの量」ではなく純粋な数。単位サフィックスを貪欲に
        // 取り込むと 3×10^8m/s の m/s が指数として読まれ、「指数は無次元でなければ」で落ちる
        // （科学表記に単位を付けるには 3×10^8*m/s か (3×10^8)*m/s と書くしかなかった）。
        // 次元を持つ単位が来たときだけ数値を切り離し、単位は掛ける側の因子として並べ直す。
        // 無次元の単位（% や °）は指数として意味を持ち今も通るので、そのまま取り込む
        // （2^3% は 2^0.03 のまま）。オフセットを持つ単位（°C）も従来どおりエラーにする
        // ——指数に置いても意味が無いうえ、1℃=274.15K を黙って掛けるほうが分かりにくい。
        if (isExponentPosition(tokens) && parsed.offset === undefined && !sameDimension(parsed.dimension, ZERO)) {
          tokens.push({ type: "quantity", value: quantity(numericValue) });
          tokens.push({ type: "operator", value: "*" });
          tokens.push({ type: "quantity", value: quantity(parsed.scale, parsed.dimension) });
        } else {
          tokens.push({ type: "quantity", value: quantity(numericValue * parsed.scale + (parsed.offset ?? 0), parsed.dimension) });
        }
      } else {
        index = whitespaceStart;
        tokens.push({ type: "quantity", value: quantity(numericValue) });
      }
      continue;
    }

    const identifierMatch = source.slice(index).match(IDENTIFIER_PATTERN);
    if (identifierMatch) {
      // "πrad"のように円周率記号πへ単位が直接続くと、識別子文字クラスの都合でπと単位が
      // 1つの識別子として貪欲にマッチしてしまい、どちらの単位・定数としても解決できない。
      // πは1文字の記号として単体で使われるのがほとんどなので、πだけを切り出して残りは
      // 通常どおり次のトークンとして解決し、上の暗黙の掛け算（parseMultiplyDivide）に委ねる。
      // "pi"（ラテン文字表記）は他の識別子と区別しづらいため対象外にする。
      // ただし"πrad"という名前の保存定数・自作関数が既にある場合は、それを優先して分割しない
      // （分割すると保存値ではなくπ×radとして誤って解決されてしまう）。
      const full = identifierMatch[0];
      const value = full.length > 1 && full.startsWith("π") && !knownIdentifiers.has(full) ? "π" : full;
      tokens.push({ type: "identifier", value });
      index += value.length;
      continue;
    }

    if (current === "Ω" || current === "%" || current === "°" || current === "√") {
      tokens.push({ type: "identifier", value: current });
      index += 1;
      continue;
    }

    throw new UnitError("unparsableCharacter", { character: current });
  }

  return tokens;
}

export function evaluateExpression(
  input: string,
  constants: SavedConstant[] = [],
  customFunctions: CustomFunctionDefinition[] = [],
  activeFunctionNames: string[] = [],
): Quantity {
  const knownIdentifiers = new Set<string>([...constants.map((item) => item.symbol), ...customFunctions.map((item) => item.name)]);
  const tokens = tokenize(input, knownIdentifiers);
  if (!tokens.length) throw new UnitError("emptyExpression");
  const constantMap = new Map(constants.map((item) => [item.symbol, item.quantity]));
  let position = 0;

  const parsePrimary = (): Quantity => {
    const token = tokens[position];
    if (!token) throw new UnitError("unexpectedEndOfExpression");
    if (token.type === "operator" && (token.value === "+" || token.value === "-")) {
      position += 1;
      // 単項の符号は**後置の `!` より後**に掛ける（`-3!` は `-(3!)` ＝ -6。数学の慣行と同じで、
      // `(-3)!` として階乗の定義域エラーにしない）。相互再帰になるが parsePostfix はこの下で
      // 定義されていて、呼ばれるのは実行時なので解決できる。
      const inner = parsePostfix();
      return token.value === "-" ? quantity(-inner.siValue, inner.dimension) : inner;
    }
    if (token.type === "quantity") {
      position += 1;
      return token.value;
    }
    if (token.type === "identifier") {
      position += 1;
      // 前置の √ は直後の項の平方根（`√3`・`√(π*a)`）。√ は識別子に使えない文字なので定数と衝突しない。
      if (token.value === "√") return squareRoot(parsePostfix());
      const constant = constantMap.get(token.value);
      if (constant) return constant;
      const customFunction = customFunctions.find((item) => item.name === token.value);
      if (customFunction && tokens[position]?.type === "leftParen") {
        if (activeFunctionNames.includes(customFunction.name)) throw new UnitError("recursiveCustomFunction", { name: customFunction.name });
        position += 1;
        const argumentsList: Quantity[] = [];
        if (tokens[position]?.type !== "rightParen") {
          while (true) {
            argumentsList.push(parseAddSubtract());
            if (tokens[position]?.type !== "comma") break;
            position += 1;
          }
        }
        if (tokens[position]?.type !== "rightParen") throw new UnitError("customFunctionMissingClosingParen", { name: customFunction.name });
        position += 1;
        if (argumentsList.length !== customFunction.parameters.length) {
          throw new UnitError("customFunctionArgumentCountMismatch", { name: customFunction.name, count: customFunction.parameters.length });
        }
        const parameterConstants: SavedConstant[] = customFunction.parameters.map((symbol, index) => ({
          symbol,
          expression: "",
          quantity: argumentsList[index],
          createdAt: "",
        }));
        return evaluateExpression(customFunction.expression, [...constants, ...parameterConstants], customFunctions, [...activeFunctionNames, customFunction.name]);
      }
      if (token.value === "atan2") {
        if (tokens[position]?.type !== "leftParen") throw new UnitError("atan2MissingOpenParen");
        position += 1;
        const y = parseAddSubtract();
        if (tokens[position]?.type !== "comma") throw new UnitError("atan2MissingComma");
        position += 1;
        const x = parseAddSubtract();
        if (tokens[position]?.type !== "rightParen") throw new UnitError("atan2MissingClosingParen");
        position += 1;
        if (!sameDimension(y.dimension, x.dimension)) throw new UnitError("atan2DimensionMismatch");
        return quantity(Math.atan2(y.siValue, x.siValue));
      }
      if (["sin", "cos", "tan", "asin", "acos", "atan", "sqrt", "ln", "log", "log2"].includes(token.value)) {
        if (tokens[position]?.type !== "leftParen") throw new UnitError("functionMissingOpenParen", { name: token.value });
        position += 1;
        const inner = parseAddSubtract();
        if (tokens[position]?.type !== "rightParen") throw new UnitError("functionMissingClosingParen", { name: token.value });
        position += 1;
        return applyMathFunction(token.value, inner);
      }
      // πは識別子として使える文字なので、normalize()で"pi"へ書き換えずそのままトークン化する
      // （書き換えてしまうと、ユーザーが「π = 3」と定義しても定数表の引き当てに失敗し、
      // 円周率で上書きされてしまう）。定義が無いときだけ、ここで円周率として解決する。
      if (token.value === "pi" || token.value === "π") return quantity(Math.PI);
      if (token.value === "e") return quantity(Math.E);
      let parsedIdentifierUnit: UnitDefinition;
      try {
        parsedIdentifierUnit = parseUnit(token.value);
      } catch {
        throw new UnitError("unknownIdentifier", { name: token.value });
      }
      // オフセットを持つ単位は「その単位での値」としてしか意味を持たない。ここでscaleと
      // dimensionだけ返すとoffsetが黙って落ち、例えば華氏相当の自作単位fahで "2*fah" が
      // エラーにならず 1.111K になる（"32fah" は正しく273.15K）。同じ式の中で書き方によって
      // 別の意味になるので、parseUnitの既存ルール（単独使用のみ）に合わせて弾く。
      // 組み込みの°C・°Fは記号に°を含み識別子トークンにならないためこの経路に来ないが、
      // 自作単位は英字のみなので到達しうる。
      if (parsedIdentifierUnit.offset !== undefined) throw new UnitError("temperatureUnitStandalone");
      return quantity(parsedIdentifierUnit.scale, parsedIdentifierUnit.dimension);
    }
    if (token.type === "leftParen") {
      position += 1;
      const inner = parseAddSubtract();
      if (tokens[position]?.type !== "rightParen") throw new UnitError("missingClosingParen");
      position += 1;
      return inner;
    }
    throw new UnitError("invalidExpressionSyntax");
  };

  /**
   * 後置の `!`（階乗）。**べき乗より先に適用する**ので `2^3!` は `2^(3!)` ＝ 64、
   * `3!^2` は `(3!)^2` ＝ 36 になる（数学の慣行と同じ）。`5!!` のように続けて書けば
   * `(5!)!` として読む。
   */
  const parsePostfix = (): Quantity => {
    let value = parsePrimary();
    while (tokens[position]?.type === "operator" && (tokens[position] as { value: string }).value === "!") {
      position += 1;
      value = factorial(value);
    }
    return value;
  };

  const parsePower = (): Quantity => {
    const left = parsePostfix();
    const nextToken = tokens[position];
    if (nextToken?.type === "operator" && nextToken.value === "^") {
      position += 1;
      return exponentiate(left, parsePower());
    }
    return left;
  };

  const parseMultiplyDivide = (): Quantity => {
    let left = parsePower();
    while (true) {
      const nextToken = tokens[position];
      if (nextToken?.type === "operator" && ["*", "/"].includes(nextToken.value)) {
        const operator = nextToken.value;
        position += 1;
        const right = parsePower();
        left = operator === "*" ? multiply(left, right) : divide(left, right);
        continue;
      }
      // 演算子なしで識別子や"("が続く場合は暗黙の掛け算として扱う（例: "2π"、"πrad"→"π"*"rad"、
      // "3(2+4)"）。数量どうしの並び（例: "2 3"）は演算子の書き忘れの誤りである可能性が高いため
      // 対象外にし、従来どおりinvalidExpressionSyntaxで弾く。
      if (nextToken?.type === "identifier" || nextToken?.type === "leftParen") {
        left = multiply(left, parsePower());
        continue;
      }
      break;
    }
    return left;
  };

  const parseAddSubtract = (): Quantity => {
    let left = parseMultiplyDivide();
    while (true) {
      const nextToken = tokens[position];
      if (!nextToken || nextToken.type !== "operator" || !["+", "-"].includes(nextToken.value)) break;
      const operator = nextToken.value;
      position += 1;
      const right = parseMultiplyDivide();
      left = operator === "+" ? add(left, right) : subtract(left, right);
    }
    return left;
  };

  const result = parseAddSubtract();
  if (position !== tokens.length) throw new UnitError("invalidExpressionSyntax");
  return result;
}

const CONSTANT_DEFINITION_PATTERN = new RegExp(`^([${IDENTIFIER_START_CHAR_CLASS}][${IDENTIFIER_BODY_CHAR_CLASS}]*)\\s*=\\s*(.+)$`);

export function parseConstantDefinition(input: string, constants: SavedConstant[] = []) {
  const match = input.trim().match(CONSTANT_DEFINITION_PATTERN);
  if (!match) throw new UnitError("invalidConstantDefinitionFormat");
  const [, symbol, expression] = match;
  return { symbol, expression, quantity: evaluateExpression(expression, constants) };
}

export function formatNumber(value: number): string {
  if (Object.is(value, -0)) return "0";
  if (value === 0) return "0";
  if (Math.abs(value) >= 1e7 || Math.abs(value) < 1e-6) return value.toExponential(6).replace(/\.?(0+)e/, "e");
  return Number(value.toPrecision(10)).toString();
}

/**
 * 表示できる有効数字の上限。**有効数字の推定（lib/significant-figures.ts）とは別の話**で、
 * こちらは「桁が読めなかったときでも画面に10桁並べない」ための表示上の切り詰め。
 * 利用者が設定タブで変えられる（既定6桁。`lib/global-settings.tsx` の `resultDigits`）。
 */
export const MAX_DISPLAY_DIGITS = 10;

/**
 * 設定タブの「丸めなし」。**10桁では表せない値をそのまま出すための逃げ道**で、
 * `3333333333333`（13桁）のように打てるのに表示では別の値になってしまう入力に効く。
 *
 * **既定にはしないこと。** 上限を外すと倍精度の素の値がそのまま出るので、`0.1 + 0.2` が
 * `0.30000000000000004` になる。普段の画面では雑音でしかなく、桁を自分で見に行きたい人だけが
 * 選ぶ設定として置いてある。
 */
export const RESULT_DIGITS_UNLIMITED = 0;
/** `Intl.NumberFormat` の `maximumSignificantDigits` が受け付ける最大値。 */
const MAX_INTL_SIGNIFICANT_DIGITS = 21;

/** 「丸めなし」か。0以下・非数（設定の読み込みが壊れた場合）はどちらも上限なしに倒す。 */
export function isUnlimitedDisplayDigits(maxDigits: number = MAX_DISPLAY_DIGITS): boolean {
  return !Number.isFinite(maxDigits) || Math.round(maxDigits) <= RESULT_DIGITS_UNLIMITED;
}

/**
 * 上限を掛けずに、その倍精度の値を一意に表せる最短の表記で出す（「丸めなし」用）。
 * 指数表記へ落とす境目は `formatNumber` と同じにして、設定を変えたときに表記の形まで
 * 変わらないようにする。**`toExponential()` は引数なしで呼ぶこと**——桁数を渡すとそこで
 * 丸まり、上限を外した意味が無くなる。
 */
function formatNumberExact(value: number): string {
  if (value === 0 || Object.is(value, -0)) return "0";
  if (Math.abs(value) >= 1e7 || Math.abs(value) < 1e-6) return value.toExponential();
  return String(value);
}

export function formatNumberForLocale(value: number, locale?: string, maxDigits: number = MAX_DISPLAY_DIGITS): string {
  const unlimited = isUnlimitedDisplayDigits(maxDigits);
  const digits = Math.max(1, Math.min(MAX_DISPLAY_DIGITS, Math.round(maxDigits)));
  // ロケールが無い・指数表記になる範囲は Intl を通さないので、桁の上限は自分で掛ける。
  if (!locale || Math.abs(value) >= 1e7 || (Math.abs(value) < 1e-6 && value !== 0)) {
    if (unlimited) return formatNumberExact(value);
    return formatNumber(digits === MAX_DISPLAY_DIGITS ? value : Number(value.toPrecision(digits)));
  }
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: unlimited ? MAX_INTL_SIGNIFICANT_DIGITS : digits, useGrouping: false }).format(Object.is(value, -0) ? 0 : value);
}

/**
 * 表示桁の上限（設定タブの `resultDigits`）で**実際に値が変わったとき**だけ、上限を掛けない
 * 表記（10桁）を返す。画面はこれを小さく併記して「これは丸めた値だ」と分かるようにする。
 *
 * 【なぜ要るか】4桁にしていると `2.553 mA` が**ちょうどの値と見分けられない**（利用者からの指摘）。
 * 有効数字の丸め（`lib/significant-figures.ts` の `roundedFrom`）は既に同じ形で元の値を併記して
 * いるので、表示桁の切り詰めも同じ見せ方にそろえる。
 *
 * 基準は `MAX_DISPLAY_DIGITS`（10桁）で、**倍精度の素の値ではない**。素の値にすると
 * `2.5531914893617023` のような17桁が併記されることになり、有効数字の併記と桁数がそろわない。
 * 「丸めなし」を選んでいるときは切り詰めそのものが起きないので `null`。
 */
export function displayDigitsRoundedFrom(value: number, locale?: string, maxDigits: number = MAX_DISPLAY_DIGITS): string | null {
  if (isUnlimitedDisplayDigits(maxDigits)) return null;
  const shown = formatNumberForLocale(value, locale, maxDigits);
  const full = formatNumberForLocale(value, locale, MAX_DISPLAY_DIGITS);
  return shown === full ? null : full;
}

// dimension・localeから組み立てる文字列自体は無次元かどうかの判定に使わず、
// isDimensionless(dimension)を直接見て判定する（言語によって文言が変わるため、
// 以前のような「戻り値の文字列が"無次元"かどうかを比較する」実装だと英語UIで壊れる）。
/** 1因子ぶんの表記。0.5刻みの指数は整数部と √ に分ける（m^0.5 → √m、m^1.5 → m·√m）。 */
function formatDimensionFactor(label: string, power: number): string {
  const whole = Math.floor(power);
  const integerPart = whole === 0 ? "" : `${label}${whole === 1 ? "" : toSuperscript(whole)}`;
  if (Number.isInteger(power)) return integerPart;
  return integerPart ? `${integerPart}·√${label}` : `√${label}`;
}

export function formatDimension(dimension: Dimension, locale?: string): string {
  const labels = ["m", "kg", "s", "A", "K", "mol", "cd"];
  const numerator: string[] = [];
  const denominator: string[] = [];
  dimension.forEach((power, index) => {
    if (power > 0) numerator.push(formatDimensionFactor(labels[index], power));
    if (power < 0) denominator.push(formatDimensionFactor(labels[index], -power));
  });
  if (!numerator.length && !denominator.length) return dimensionlessLabel(languageFromLocale(locale));
  if (!denominator.length) return numerator.join("·");
  return `${numerator.length ? numerator.join("·") : "1"}/${denominator.join("·")}`;
}

export function convertQuantity(input: Quantity, targetUnit: string, locale?: string): { value: number; unit: string } {
  const parsed = parseUnit(targetUnit);
  if (!sameDimension(input.dimension, parsed.dimension)) {
    throw new UnitError("incompatibleTargetUnit", { targetUnit });
  }
  return { value: (input.siValue - (parsed.offset ?? 0)) / parsed.scale, unit: targetUnit.trim() || dimensionlessLabel(languageFromLocale(locale)) };
}

export function formatQuantity(input: Quantity, targetUnit?: string, locale?: string, maxDigits?: number): string {
  if (targetUnit?.trim()) {
    const converted = convertQuantity(input, targetUnit, locale);
    return `${formatNumberForLocale(converted.value, locale, maxDigits)} ${converted.unit}`;
  }
  if (isDimensionless(input.dimension)) return formatNumberForLocale(input.siValue, locale, maxDigits);
  return `${formatNumberForLocale(input.siValue, locale, maxDigits)} ${formatDimension(input.dimension, locale)}`;
}

export function hasSameDimension(left: Quantity, right: Quantity) {
  return sameDimension(left.dimension, right.dimension);
}

export function getCompatibleUnitGroups(dimension: Dimension): UnitGroup[] {
  return UNIT_GROUPS.filter((group) => sameDimension(group.dimension, dimension));
}

const REGIONAL_PRIORITY: Record<UnitSystem, Record<string, string[]>> = {
  metric: { length: ["m", "km", "cm", "mm"], area: ["m²", "km²", "cm²"], volume: ["L", "mL", "m³"], mass: ["kg", "g", "mg"], temperature: ["°C", "K"], velocity: ["m/s", "km/h", "cm/s", "kine", "kt"], acceleration: ["m/s²", "Gal", "mGal", "G"], pressure: ["Pa", "kPa", "bar"], energy: ["J", "kJ", "Wh"], power: ["W", "kW"], fuelEconomy: ["km/L", "mpg"], stressIntensity: ["MPa√m"] },
  // areaMomentOfInertia のみ、既存グループと違って米国式(in⁴)を先頭にする実益があるため追加する。
  // それ以外の新規グループ（density/resistance/charge/capacitance/magneticFlux/springConstant/
  // specificHeatCapacity/molarMass/molarEnergy/molarConcentration）は地域ごとの慣用単位が
  // 存在しない（SI単位のみ）ため、あえて優先度を設定しない。未設定でも getRegionalUnits は
  // `?? []` で空配列にフォールバックし、そのままgroup.units全件を返すため壊れない。
  us: { length: ["in", "ft", "yd", "mi"], area: ["in²", "ft²", "yd²", "acre"], volume: ["gal", "qt", "pt"], mass: ["lb", "oz"], temperature: ["°F"], velocity: ["mph", "ft/s", "kt", "m/s"], acceleration: ["ft/s²", "G", "m/s²", "Gal", "mGal"], pressure: ["psi", "atm"], energy: ["BTU", "Wh"], power: ["hp", "W"], fuelEconomy: ["mpg", "km/L"], stressIntensity: ["ksi√in", "MPa√m"], areaMomentOfInertia: ["in⁴", "mm⁴", "cm⁴", "m⁴"] },
  uk: { length: ["mm", "m", "km", "mi"], area: ["m²", "acre"], volume: ["L", "pt"], mass: ["kg", "st", "lb"], temperature: ["°C"], velocity: ["mph", "km/h", "kt", "m/s"], acceleration: ["m/s²", "G", "Gal"], pressure: ["bar", "psi"], energy: ["kJ", "Wh"], power: ["kW", "hp"], fuelEconomy: ["mpgUK", "km/L"], stressIntensity: ["MPa√m"] },
};

/** 地域の優先単位を先頭に置きつつ、そのカテゴリの全単位を返す。 */
export function getGroupUnitsForSystem(group: UnitGroup, system: UnitSystem): UnitOption[] {
  const prioritized = getRegionalUnits(group, system);
  const rest = group.units.filter((unitOption) => !prioritized.includes(unitOption));
  return [...prioritized, ...rest];
}

export function getRegionalUnits(group: UnitGroup, system: UnitSystem): UnitOption[] {
  const priority = REGIONAL_PRIORITY[system][group.id] ?? [];
  const selected = priority.map((symbol) => group.units.find((unitOption) => unitOption.symbol === symbol)).filter((unitOption): unitOption is UnitOption => Boolean(unitOption));
  return selected.length ? selected : group.units;
}

export type UnitSearchResult = { group: UnitGroup; unit: UnitOption };

export function searchUnitOptions(query: string, system: UnitSystem, limit = 12): UnitSearchResult[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const results = UNIT_GROUPS.flatMap((group) => getRegionalUnits(group, system).map((unitOption) => ({ group, unit: unitOption })))
    .filter(({ group, unit: unitOption }) => unitSearchText(group, unitOption).includes(normalized));
  return results.slice(0, limit);
}

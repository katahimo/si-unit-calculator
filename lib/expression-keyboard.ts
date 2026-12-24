/**
 * 電卓と計算ノートが共用する式キーボード（components/ui/expression-keyboard.tsx）の定義。
 * 並びをここに1本化しておくことで、2画面のキー配置が食い違わない（実際に「電卓とノートで
 * キー配置が違う」と指摘された）。
 */

/** キーパッドの1キー。`insert` が無ければ `label` をそのまま式へ入れる。 */
export type ExpressionKey = {
  label: string;
  /** ラベルと実際に入る文字が違うキー。 */
  insert?: string;
};

/** キーパッドの1セル。`span` は横に使う列数（`=` だけが2列ぶん）。 */
export type ExpressionCell = ExpressionKey & { span?: 2 };

/**
 * キーパッド本体は5列4段。関数電卓（Casio fx 系）の数字まわりと同じ並び。
 *
 * ```
 * 7 8 9   ⌫ AC
 * 4 5 6   × ÷
 * 1 2 3   + −
 * 0 . ×10ⁿ  =      `=` は最も押すキーなので2列ぶん使う
 * ```
 *
 * 演算子の × ÷ / + − は右の2×2に固める（1つでも離すと押しにくいと指摘された）。
 * 括弧・べき乗は数字の上の低い行（EXPRESSION_FUNCTION_KEYS）に置く。カーソルキーは式に文字を入れない
 * キーなので、数字から離してキーボードの最上段（入力欄の側）にまとめる。
 */
export const EXPRESSION_CELLS: readonly ExpressionCell[] = [
  { label: "7" }, { label: "8" }, { label: "9" }, { label: "⌫" }, { label: "AC" },
  { label: "4" }, { label: "5" }, { label: "6" }, { label: "×" }, { label: "÷" },
  { label: "1" }, { label: "2" }, { label: "3" }, { label: "+" }, { label: "-" },
  { label: "0" }, { label: "." }, { label: "×10ⁿ", insert: "×10^" }, { label: "=", span: 2 },
];
export const EXPRESSION_KEY_COLUMNS = 5;

/**
 * 数字キーの上の1行。関数電卓で数字のすぐ上に並ぶもののうち、式を組むのに毎回要るものだけを置く
 * （sin・log などは `f(x)` パネル）。高さは数字キーより低い。
 */
export const EXPRESSION_FUNCTION_KEYS: readonly ExpressionKey[] = [
  { label: "√" }, { label: "x²", insert: "²" }, { label: "xʸ", insert: "^" }, { label: "x!", insert: "!" }, { label: "(" }, { label: ")" },
];

/** 見た目を数字と分ける演算子キー。 */
export const OPERATOR_KEYS: ReadonlySet<string> = new Set(["×", "÷", "+", "-"]);

/**
 * キーのセルの余白。外側の View に付くので、キー本体の Pressable にはこの値の hitSlop を付けて
 * 当たり判定をセル全体へ広げる（余白のぶんだけ隣のキーとの継ぎ目に無反応な帯ができる。実機で報告）。
 */
export const KEY_CELL_PADDING = 3;

/** SI 接頭語キー。単位パネルの上段に出す。 */
export const PREFIX_KEYS = ["p", "n", "µ", "m", "c", "k", "M", "G"] as const;

/**
 * `ABC` パネル（英字だけの自前キーボード）。OS のキーボードは日本語入力だと全角の `ｍ` が入って
 * 単位として認識されないので、半角英字だけを打てる列を持つ。
 *
 * **並びは QWERTY ではなく abc 順**（2026-09-20）。ここで打つのは文章ではなく単位記号と定数名の
 * 1〜3文字で、QWERTY の指の記憶が働く長さではない。`kΩ` の `k`、`mpa` の `p` のように**1文字を
 * 探す**操作なので、五十音順の索引と同じく abc 順の方が早く見つかる。
 *
 * `_` は定数名に使える（`lib/units.ts` の識別子文字集合に含まれる）。大文字は `⇧` で切り替える
 * （`SHIFT_KEY`。1文字ぶんではなく**固定**——`MPa`・`kWh` のように大文字が続く単位記号が多い）。
 *
 * **英字以外に `=` も置く。** 定数の定義（`R = 4.7kΩ`）に要る。キーパッド本体の `=` は確定で、
 * 文字としての `=` は入らない。
 * **階乗の `!` はここに置かない**——押した時点で値が変わる「計算するキー」なので、打った文字が
 * そのまま残る英字に混ぜると何が起きるか分からない。数字の上の行（EXPRESSION_FUNCTION_KEYS）の側。
 */
export const ALPHABET_ROWS: readonly (readonly string[])[] = [
  ["a", "b", "c", "d", "e", "f", "g", "h"],
  ["i", "j", "k", "l", "m", "n", "o", "p"],
  ["q", "r", "s", "t", "u", "v", "w", "x"],
  ["y", "z", "_", "=", "⇧"],
];
export const SHIFT_KEY = "⇧";

/**
 * `f(x)` パネルの末尾に足すべき乗のキー。よく使う `x²`・`xʸ`・`x!` は EXPRESSION_FUNCTION_KEYS にある。
 */
export const EXTRA_POWER_KEYS: readonly ExpressionKey[] = [
  { label: "x³", insert: "³" }, { label: "x⁻¹", insert: "⁻¹" },
];

/**
 * `定数` パネルに出す数学定数。`π`・`e` は評価器（lib/units.ts）がそのまま読む。
 * 以前は `f(x)` の末尾にあったが、**関数ではなく値**なので定数側へ移した。
 */
export const MATH_CONSTANT_KEYS: readonly { symbol: string; value: number }[] = [{ symbol: "π", value: Math.PI }, { symbol: "e", value: Math.E }];

/**
 * パネルの中のキーを何列で並べるか。`ABC` が行ごとに並ぶのと同じ見え方にするため、関数も記号も
 * 横スクロールではなく**固定幅のセルを折り返す**グリッドで出す（横スクロールは端に何が隠れているか
 * 分からず、目的の関数を探すのに毎回スクロールが要る、と指摘された）。
 *
 * 列数が違うのはラベルの長さが違うため: 関数は `atan2(` の6文字が入る幅が要り、記号は1文字なので
 * `ABC` と同じ10列に揃えられる。**余った枠は引き伸ばさず空けること**——`flex: 1` で埋めると
 * 最終行のキーだけ極端に広くなる（下付き文字は22文字＝10列で最終行が2個）。
 */
export const FUNCTION_KEY_COLUMNS = 5;
export const SYMBOL_KEY_COLUMNS = 10;

/** ツール行で選べるパネル。null はパネルを畳んだ状態。 */
export type KeyboardTool = "constants" | "functions" | "symbols" | "alphabet" | "units";

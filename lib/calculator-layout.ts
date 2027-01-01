import type { TextStyle } from "react-native";

// 端末の「フォントサイズ」「表示サイズ」を大きくした状態で電卓画面を開くと、キーパッドが
// タブバーの下へ押し出されて数字キーが押せなくなる（実機報告）。電卓は他のタブと違って
// 「1画面に収める・縦スクロールさせない」構成なので、伸びたぶんを逃がす場所が middle しか無く、
// そこが下限まで縮んでもまだ足りない。そこで (1) 文字の拡大率に上限を設け、(2) 画面が低いときは
// キーの高さと行間を段階的に詰めて、必ずキーパッド全段が画面に入るようにする。
//
// 拡大を完全に無視（allowFontScaling={false}）はしない。1.2倍までは端末の設定に従う
// ——「大きめ」設定の人が読めなくなる方が損失が大きいため。
export const CALCULATOR_MAX_FONT_SCALE = 1.2;

export type CalculatorLayout = {
  // styleのfontSizeに掛ける係数。OSの拡大率と掛け合わせて CALCULATOR_MAX_FONT_SCALE に収める。
  fontFactor: number;
  // キーパッド1キーの高さ。フォント設定では伸びない（dp指定）ので、段階で詰める。
  keyHeight: number;
  // 編集キー・接頭語キー・16進のA〜F行の高さ。
  keyRowMinHeight: number;
  keyRowGap: number;
  screenGap: number;
  /**
   * 計算ボックスの下端の1行（答えの読み方の切り替え・案内）の高さ。**中身に関わらず固定する。**
   * 中身なりにすると、打鍵のたびに入力欄が上下に動く。
   */
  sheetFooterHeight: number;
  // 計算ボックス（過去の計算と入力中の行）の下限。余った縦はすべてここへ回る。
  sheetMinHeight: number;
  /**
   * パネル（`f(x)`・`αβ`・`ABC`・`定数`）を**折り返さず1行の横スクロールで出すか**。
   * 縦に余裕のある端末では折り返したグリッドの方が一覧できて速いが、低い端末では3〜4行ぶんの
   * 縦が結果カードを押し潰す（`middle` は下限まで縮むと中身が切れる）。**1行に畳めば、どのパネルを
   * 開いても縦は1行ぶんで済む**——端に隠れたキーはスクロールで出す。
   */
  panelsScrollHorizontally: boolean;
  // **キーパッド下段とタブバーの間の余白。**
  // ここが狭いと、右下の `=`（いちばん押すキー）を狙った指が行き過ぎて真下の「設定」タブに
  // 当たり、画面ごと切り替わる（実機で報告された。以前は全段階で 4dp ＝実測 6.4dp・約1mm しか
  // 離れておらず、指の接地面 8〜10mm に対して緩衝が無いに等しかった）。
  // **余白を取れるのは縦に余裕がある段階だけ**なので、画面が低い段階では従来どおり詰めたまま
  // にする（キーが押せなくなる方が困る、というこのファイルの既定の優先順に従う）。
  screenPaddingBottom: number;
  resultCardPaddingVertical: number;
  /**
   * **式キーボードのパネル（既定は「単位」）を最初から開いておくか。**
   * 接頭語キー行と、入力欄の下の単位レールで合わせて約70dp使う。縦に余裕のある端末では開いていた方が
   * 単位を打つ手数が減るが、低い端末ではその70dpが結果カードの表示域そのものなので畳んでおく
   * （「単位」を押せば従来どおり出る）。
   */
  keyboardPanelOpenByDefault: boolean;
};

type LayoutStage = Omit<CalculatorLayout, "fontFactor" | "panelsScrollHorizontally">;

// sheetMinHeight は、式の1行と、その下に出る単位の候補（約40dp）が入る高さ。
const REGULAR: LayoutStage = { sheetFooterHeight: 36, sheetMinHeight: 98, keyboardPanelOpenByDefault: true, keyHeight: 42, keyRowGap: 6, keyRowMinHeight: 30, resultCardPaddingVertical: 10, screenPaddingBottom: 12, screenGap: 6 };
const COMPACT: LayoutStage = { sheetFooterHeight: 34, sheetMinHeight: 90, keyboardPanelOpenByDefault: true, keyHeight: 38, keyRowGap: 5, keyRowMinHeight: 28, resultCardPaddingVertical: 9, screenPaddingBottom: 4, screenGap: 5 };
const DENSE: LayoutStage = { sheetFooterHeight: 32, sheetMinHeight: 84, keyboardPanelOpenByDefault: false, keyHeight: 34, keyRowGap: 4, keyRowMinHeight: 26, resultCardPaddingVertical: 7, screenPaddingBottom: 4, screenGap: 4 };
// 文字を最大まで大きくした低い端末（表示サイズも大きくしていると dp の画面高さ自体が縮む）向け。
// ここまで来たら結果カードはほぼ畳まれてよい（中身はこの中でスクロールする）——キーが押せない方が困る。
// 押しやすさの下限（44dp）は割るが、押せる状態にする方を優先する。
const ULTRA: LayoutStage = { sheetFooterHeight: 32, sheetMinHeight: 78, keyboardPanelOpenByDefault: false, keyHeight: 30, keyRowGap: 3, keyRowMinHeight: 24, resultCardPaddingVertical: 6, screenPaddingBottom: 4, screenGap: 3 };

export const resolveFontFactor = (fontScale: number, cap = CALCULATOR_MAX_FONT_SCALE) => {
  // fontScale が読めない環境（テスト・Web の一部）では等倍のまま扱う。縮める方向にしか働かせない。
  if (!Number.isFinite(fontScale) || fontScale <= 0) return 1;
  return fontScale > cap ? cap / fontScale : 1;
};

/**
 * `bannerHeight` は**いま画面の最上部を占めているバナー広告の高さ**（無料ユーザーだけ50dp、
 * Pro・Webでは0）。**画面の高さからこれを引いてから段階を選ぶ。** 引かないと、同じ640dpの端末でも
 * 無料ユーザーだけ50dp足りない状態で「余裕のある段階」の寸法が使われ、結果カードが先に潰れる。
 * **Webではバナーが出ない**ので、Playwrightで測った値はこの50dpを含まない——実機の無料ユーザーと
 * 突き合わせるときは必ずこの引き算を通すこと。
 *
 * `sideBySide` は計算ボックスとキーパッドを横に並べるとき（PC幅の Web）。縦を取り合わないので、
 * パネルを1行に畳むのは、キーパッドだけで縦が埋まる高さ（スマホの横向きなど）に限る。
 */
export const resolveCalculatorLayout = ({ bannerHeight = 0, fontScale, height, sideBySide = false }: { bannerHeight?: number; fontScale: number; height: number; sideBySide?: boolean }): CalculatorLayout => {
  const fontFactor = resolveFontFactor(fontScale);
  // 文字が上限いっぱいまで大きい端末は、同じ画面高さでも必要な縦が増える。高さをその倍率で
  // 割った「実効の高さ」で段階を選ぶと、フォント拡大と画面の低さを1つの物差しで扱える。
  const cappedScale = Number.isFinite(fontScale) && fontScale > 0 ? Math.min(fontScale, CALCULATOR_MAX_FONT_SCALE) : 1;
  const banner = Number.isFinite(bannerHeight) && bannerHeight > 0 ? bannerHeight : 0;
  const usableHeight = Number.isFinite(height) && height > 0 ? Math.max(height - banner, 1) : 0;
  const effectiveHeight = usableHeight > 0 ? usableHeight / cappedScale : REGULAR_HEIGHT_THRESHOLD;
  // 640 は現状の基準端末（360×640 でキーパッド下端546.5・タブバー上端573）。ここは詰めない。
  const base = effectiveHeight >= REGULAR_HEIGHT_THRESHOLD
    ? REGULAR
    : effectiveHeight >= COMPACT_HEIGHT_THRESHOLD
      ? COMPACT
      : effectiveHeight >= DENSE_HEIGHT_THRESHOLD
        ? DENSE
        : ULTRA;
  return { ...base, fontFactor, panelsScrollHorizontally: effectiveHeight < (sideBySide ? DENSE_HEIGHT_THRESHOLD : PANEL_GRID_HEIGHT) };
};

const REGULAR_HEIGHT_THRESHOLD = 640;
const COMPACT_HEIGHT_THRESHOLD = 560;
const DENSE_HEIGHT_THRESHOLD = 480;
// `ABC` パネルを折り返しても、2行の式と重なってキーパッドが動かない高さ。
const PANEL_GRID_HEIGHT = 720;

const roundToHalf = (value: number) => Math.round(value * 2) / 2;

// StyleSheet.create へ渡す前に、文字まわりの寸法だけを一律で縮める。Text は端末の設定で
// 自動的に拡大されるので、style 側を factor 倍しておくと「拡大率の上限」として働く。
// React 19 では Text.defaultProps が効かないため、maxFontSizeMultiplier を全Textに配る代わりに
// スタイル定義を1箇所で加工する（渡し忘れが起きない）。
export const scaleFontSizes = <T extends Record<string, object>>(definitions: T, factor: number): T => {
  if (factor >= 1) return definitions;
  const scaled: Record<string, object> = {};
  for (const [name, style] of Object.entries(definitions)) {
    const text = style as TextStyle;
    const hasFontSize = typeof text.fontSize === "number";
    const hasLineHeight = typeof text.lineHeight === "number";
    if (!hasFontSize && !hasLineHeight) {
      scaled[name] = style;
      continue;
    }
    scaled[name] = {
      ...style,
      ...(hasFontSize ? { fontSize: roundToHalf((text.fontSize as number) * factor) } : null),
      ...(hasLineHeight ? { lineHeight: roundToHalf((text.lineHeight as number) * factor) } : null),
    };
  }
  return scaled as T;
};

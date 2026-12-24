/** @jsxImportSource react */
import { type ReactNode, useEffect, useRef } from "react";
import { Pressable, type PressableProps } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";

import { type ThemeColorPalette } from "@/constants/theme";

// 色分けした式を描く部品。電卓の計算ボックスと計算ノートの欄が共用する。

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
export function ExpressionCaret({ colors, fontSize = 18 }: { colors: ThemeColorPalette; fontSize?: number }) {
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
      // **高さは文字サイズから導く。** 固定値で置くと文字サイズを変えたときに
      // キャレットだけ取り残されて、行の中で高さが合わなくなる（19px時代の 22 がそれだった）。
      style={[{ backgroundColor: colors.caret, borderRadius: 1, height: fontSize + 3, width: 2 }, animatedStyle]}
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
export function ExpressionPiece({ accessibilityLabel, children, length, onPlaceCaret, onPress, proportional, start, style }: {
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

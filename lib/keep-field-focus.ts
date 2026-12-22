import { Platform } from "react-native";

// Web ではキー・チップ（Pressable）が mousedown でフォーカスを奪い、編集中の欄が blur してキャレットが
// 消える（`◀ ▶` を押しても内部の位置は動くのに画面では何も見えず、「効かない」と報告された）。
// mousedown の既定動作を止めるとフォーカスは欄に残り、クリック（onPress）はそのまま届く。
// RN の ViewProps に onMouseDown は無いが、react-native-web の View は mouseProps として DOM へ渡す。
export const keepFieldFocusProps = Platform.OS === "web"
  ? ({ onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() } as object)
  : {};

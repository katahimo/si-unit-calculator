import type { Ref } from "react";
import { Platform, TextInput, type TextInputProps, type TextStyle } from "react-native";

import { useColors } from "@/hooks/use-colors";

/**
 * キャレットを電卓の入力欄と同じ色（colors.caret）で描く TextInput。
 * 指定の口がプラットフォームごとに違う: Android は cursorColor、iOS は selectionColor、
 * Web は CSS の caret-color（react-native-web は前の2つを受け取らない）。
 */
export function CaretTextInput({ style, ...props }: TextInputProps & { ref?: Ref<TextInput> }) {
  const { caret } = useColors();
  const colorProps = Platform.select({
    android: { cursorColor: caret, selectionHandleColor: caret },
    ios: { selectionColor: caret },
    default: {},
  });
  // caretColor は React Native の TextStyle に無い、Web だけの指定。
  const webStyle = Platform.OS === "web" ? ({ caretColor: caret } as TextStyle) : null;
  return <TextInput {...colorProps} {...props} style={[style, webStyle]} />;
}

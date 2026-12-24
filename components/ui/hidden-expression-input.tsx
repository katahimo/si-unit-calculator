/** @jsxImportSource react */
import { type Ref, useEffect, useState } from "react";
import { TextInput, type TextInputProps } from "react-native";

type Caret = { start: number; end: number };

/**
 * OSのキーボードの受け口になる、見えない TextInput。
 *
 * `caret` を新しいオブジェクトで渡すと、その位置へキャレットを一度だけ移す。反映したら手放し、以降は
 * 利用者のカーソル操作と競合しない。手放す state をここに閉じてあるのは、電卓画面に置くと
 * 1打鍵ごとに画面全体がもう一度描き直されるため。
 */
export function HiddenExpressionInput({ caret, ...props }: Omit<TextInputProps, "selection"> & { caret: Caret | null; ref?: Ref<TextInput> }) {
  const [released, setReleased] = useState<Caret | null>(null);
  useEffect(() => {
    if (!caret) return;
    const timer = setTimeout(() => setReleased(caret), 0);
    return () => clearTimeout(timer);
  }, [caret]);
  return <TextInput {...props} caretHidden selection={caret && caret !== released ? caret : undefined} />;
}

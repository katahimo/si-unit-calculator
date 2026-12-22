import { memo, useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

import { ExpressionKeyboard } from "@/components/ui/expression-keyboard";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { type ThemeColorPalette } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { type CalculatorLayout } from "@/lib/calculator-layout";
import { type KeyboardTool } from "@/lib/expression-keyboard";
import { type AppLanguage } from "@/lib/i18n";
import { keepFieldFocusProps } from "@/lib/keep-field-focus";

const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

type Props = {
  language: AppLanguage;
  layout: CalculatorLayout;
  /** 今どの欄を編集しているかを上段に出す（キーパッドは画面の下端に固定され、欄と離れるため）。 */
  fieldLabel: string;
  /** OS のキーボードをこの欄に出している最中か。true の間はキーの並びを畳み、上段だけ残す。 */
  isOsKeyboardActive: boolean;
  labels: { dismiss: string };
  /** 編集中の欄で参照できる定数・先行手順の記号。「定数」パネルに π・e の後ろへ並ぶ。 */
  symbols: readonly string[];
  /** 点灯させる接頭語キー（useUnitRail の activePrefix）。 */
  activePrefix: string | null;
  onKey: (key: string) => void;
  onInsert: (text: string) => void;
  onPrefix: (prefix: string) => void;
  onMoveCaret: (delta: 1 | -1) => void;
  onToggleOsKeyboard: () => void;
  onDismiss: () => void;
};

/**
 * 計算ノートの「名前＝式」欄に付くキーパッド。中身は電卓と同じ ExpressionKeyboard で、
 * ここが足すのは上段（編集中の欄名・閉じる）だけ。
 *
 * **単位の候補（UnitRail）はここに置かない。** 画面側が編集中の欄のすぐ下に出す——候補は
 * 「いま打っている式のどこをどう変えるか」を示すものなので、欄から離すと何の候補か分かりにくい
 * （利用者からの指摘。電卓も同じ配置）。出すのは編集中の1欄だけで、全部の欄には並べない。
 *
 * **記号（定数・先行手順）は単位レールに混ぜない。** 以前は同じ行に記号チップと単位チップを
 * 仕切り付きで並べていたが、「単位を選ぶ行に関係のない定数が出てくる」と報告された。記号は
 * ツール行の「定数」パネルに名前だけで並ぶので、そちらへ一本化してある。
 */
export const NotebookKeypad = memo(function NotebookKeypad({ language, layout, fieldLabel, isOsKeyboardActive, labels, symbols, activePrefix, onKey, onInsert, onPrefix, onMoveCaret, onToggleOsKeyboard, onDismiss }: Props) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [tool, setTool] = useState<KeyboardTool | null>("units");
  const keyboardConstants = useMemo(() => symbols.map((symbol) => ({ symbol })), [symbols]);

  return (
    <View style={styles.root} {...keepFieldFocusProps}>
      <View style={styles.topBar}>
        <Text numberOfLines={1} style={styles.fieldLabel}>{fieldLabel}</Text>
        <Pressable accessibilityLabel={labels.dismiss} accessibilityRole="button" hitSlop={4} onPress={onDismiss} style={({ pressed }) => [styles.topBarButton, pressed && styles.pressed]}>
          <IconSymbol name="chevron.down" size={18} color={colors.primary} />
        </Pressable>
      </View>
      {/* OS のキーボードを出している間はキーの並びを畳む（キーボードの直上にキーまで積むと本文が
          ほとんど残らない）。 */}
      {isOsKeyboardActive ? null : (
        <ExpressionKeyboard
          language={language}
          layout={layout}
          tool={tool}
          onToolChange={setTool}
          onKey={onKey}
          onInsert={onInsert}
          onPrefix={onPrefix}
          activePrefix={activePrefix}
          onMoveCaret={onMoveCaret}
          // 「定数」パネルに、この手順から参照できる記号（ローカル定数と先行手順の結果）を出す。
          constants={keyboardConstants}
          isOsKeyboardActive={isOsKeyboardActive}
          // Web の TextInput は showSoftInputOnFocus を持たず、フォーカスさえあれば物理キーボードで打てる。
          onToggleOsKeyboard={Platform.OS === "web" ? undefined : onToggleOsKeyboard}
        />
      )}
    </View>
  );
});

const createStyles = (colors: ThemeColorPalette) => StyleSheet.create({
  root: { backgroundColor: colors.background, borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: 4, paddingTop: 4 },
  topBar: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "space-between", minHeight: 30, marginBottom: 2 },
  fieldLabel: { color: colors.muted, flexShrink: 1, fontFamily: mono, fontSize: 12, fontWeight: "700" },
  topBarButton: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.primaryBorder, borderRadius: 8, height: 28, justifyContent: "center", width: 44, borderWidth: 1 },
  pressed: { opacity: 0.72 },
});

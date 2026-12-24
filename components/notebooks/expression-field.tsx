import { type ReactNode, type Ref, useMemo } from "react";
import { Platform, Pressable, type StyleProp, StyleSheet, Text, TextInput, type TextInputProps, View, type ViewStyle } from "react-native";

import { ExpressionCaret, ExpressionPiece } from "@/components/ui/expression-tokens";
import { type ThemeColorPalette } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { NOTEBOOK_TEXT_METRICS, type TextMetrics } from "@/lib/expression-text-size";
import { useGlobalSettings } from "@/lib/global-settings";
import { buildCaretPreview } from "@/lib/expression-caret";
import { analyzeExpression, type ExpressionSegment } from "@/lib/unit-input";

const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

type Props = Pick<TextInputProps, "editable" | "onChangeText" | "onFocus" | "onSelectionChange" | "placeholder" | "selection" | "showSoftInputOnFocus"> & {
  ref?: Ref<TextInput>;
  accessibilityLabel: string;
  name: string;
  expression: string;
  /** この欄の式で参照できる名前。単位より先に解決される。 */
  identifiers: string[];
  /** キャレットを描く位置（`名前=式` の座標）。編集中の欄だけ渡す。 */
  caret: { start: number; end: number } | null;
  /** 候補を開いている単位（式の座標）。 */
  activeUnit: { start: number; end: number } | null;
  /** 欄を押した位置（`名前=式` の座標）。 */
  onPlaceCaret: (position: number) => void;
  /** 単位を押したとき（位置は式の座標）。 */
  onPressUnit: (segment: ExpressionSegment) => void;
  style?: StyleProp<ViewStyle>;
};

/**
 * 計算ノートの `名前=式` の欄。電卓と同じ色分けした一片を並べ、単位だけを押せるようにする。
 * 文字の入力は、上に重ねた透明な TextInput が受ける（スクロールで欄を見せるときの測定にも使うので、
 * 欄と同じ大きさにしておく）。
 */
export function ExpressionField({ ref, accessibilityLabel, activeUnit, caret, editable, expression, identifiers, name, onPlaceCaret, onPressUnit, placeholder, style, ...inputProps }: Props) {
  const colors = useColors();
  const metrics = NOTEBOOK_TEXT_METRICS[useGlobalSettings().expressionTextSize];
  const styles = useMemo(() => createStyles(colors, metrics), [colors, metrics]);
  const prefixLength = name ? name.length + 1 : 0;
  const text = `${name ? `${name}=` : ""}${expression}`;
  const segments: ExpressionSegment[] = [
    ...(name ? [{ kind: "identifier" as const, text: name, start: 0, end: name.length }, { kind: "operator" as const, text: "=", start: name.length, end: prefixLength }] : []),
    ...analyzeExpression(expression, identifiers).segments.map((segment) => ({ ...segment, start: segment.start + prefixLength, end: segment.end + prefixLength })),
  ];
  const preview = buildCaretPreview(segments, caret?.start ?? text.length, caret?.end ?? text.length);
  const caretNode = caret ? <ExpressionCaret colors={colors} fontSize={metrics.fontSize} key="caret" /> : null;
  const nodes: ReactNode[] = [];
  preview.pieces.forEach((piece, index) => {
    const { segment } = piece;
    if (caretNode && preview.caretIndex === index) nodes.push(caretNode);
    const isUnit = segment.kind === "unit" || segment.kind === "unknown-unit";
    const isActive = isUnit && activeUnit !== null && activeUnit.start + prefixLength === segment.start && activeUnit.end + prefixLength === segment.end;
    nodes.push(
      <ExpressionPiece
        accessibilityLabel={isUnit ? segment.text : undefined}
        key={`${piece.start}-${index}`}
        length={piece.text.length}
        onPlaceCaret={isUnit ? () => onPressUnit({ ...segment, start: segment.start - prefixLength, end: segment.end - prefixLength }) : onPlaceCaret}
        proportional
        start={piece.start}
        style={piece.selected && caret ? styles.selected : null}
      >
        <Text style={[styles.token, tokenStyle(styles, segment.kind), isActive && (segment.kind === "unit" ? styles.unitActive : styles.unknownActive)]}>{piece.text}</Text>
      </ExpressionPiece>,
    );
  });
  if (caretNode && preview.caretIndex === preview.pieces.length) nodes.push(caretNode);

  return (
    <Pressable disabled={editable === false} onPress={() => onPlaceCaret(text.length)} style={[styles.field, style]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <TextInput
          {...inputProps}
          ref={ref}
          accessibilityLabel={accessibilityLabel}
          autoCapitalize="none"
          autoCorrect={false}
          caretHidden
          editable={editable}
          style={styles.input}
          value={text}
        />
      </View>
      {nodes}
      {text ? null : <Text style={[styles.token, styles.placeholder]}>{placeholder}</Text>}
    </Pressable>
  );
}

type FieldStyles = ReturnType<typeof createStyles>;
const tokenStyle = (styles: FieldStyles, kind: ExpressionSegment["kind"]) =>
  kind === "unit" ? styles.unit
    : kind === "unknown-unit" || kind === "unknown-identifier" ? styles.unknown
    : kind === "identifier" ? styles.identifier
    : kind === "number" ? styles.number
    : styles.operator;

const createStyles = (colors: ThemeColorPalette, metrics: TextMetrics) => StyleSheet.create({
  field: { alignItems: "center", backgroundColor: colors.background, borderColor: colors.border, borderRadius: 10, borderWidth: 1, flexDirection: "row", flexWrap: "wrap", minHeight: 42, paddingHorizontal: 12, paddingVertical: 8, rowGap: 2 },
  input: { flex: 1, opacity: 0 },
  // 左右の padding を足さない（押した位置を、一片の幅に対する割合で文字数に直しているため）。
  token: { fontFamily: mono, fontWeight: "600", ...metrics },
  number: { color: colors.foreground },
  unit: { backgroundColor: colors.primarySurface, borderRadius: 4, color: colors.primary, fontWeight: "700" },
  identifier: { color: colors.warning },
  operator: { color: colors.muted },
  unknown: { color: colors.error, fontWeight: "700", textDecorationLine: "underline" },
  placeholder: { color: colors.placeholder },
  selected: { backgroundColor: colors.primaryBorder },
  unitActive: { backgroundColor: colors.primaryFill, color: colors.onPrimary },
  unknownActive: { backgroundColor: colors.error, color: colors.surface },
});

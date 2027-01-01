import { useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";

import { ScreenContainer } from "@/components/screen-container";
import { GooglePlayCard } from "@/components/store/google-play";
import { BackupCard } from "@/components/settings/backup-card";
import { SettingsSection } from "@/components/settings/settings-section";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconSymbol } from "@/components/ui/icon-symbol";
import { type ThemeColorPalette } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { useAds } from "@/lib/ads-provider";
import { useCalculatorStore } from "@/lib/calculator-store";
import { customUnitErrorMessage } from "@/lib/custom-unit-messages";
import { parseCustomUnit } from "@/lib/custom-units";
import { RESULT_DIGITS_OPTIONS, useGlobalSettings } from "@/lib/global-settings";
import { APP_LANGUAGES, LANGUAGE_META } from "@/lib/i18n";
import { usePro } from "@/lib/revenuecat-provider";
import { type ThemePreference, useThemeContext } from "@/lib/theme-provider";
import { CALCULATOR_TEXT_METRICS, type ExpressionTextSize } from "@/lib/expression-text-size";
import { MeasuringStandard, RESULT_DIGITS_UNLIMITED, UnitSystem } from "@/lib/units";

// 地域行を連打するとProプレビュー（Web限定の隠しスイッチ）を切り替える。誤操作で
// 踏まないよう、Android設定の「ビルド番号を7回タップ」に倣って7回・2秒以内に揃える。
const PRO_PREVIEW_TAP_THRESHOLD = 7;
const PRO_PREVIEW_TAP_WINDOW_MS = 2000;

export default function SettingsScreen() {
  const { expressionTextSize, language, locale, measuringStandard, resultDigits, setExpressionTextSize, setLanguage, setMeasuringStandard, setResultDigits, t, unitSystem, setUnitSystem } = useGlobalSettings();
  const { themePreference, setThemePreference } = useThemeContext();
  const { adFree, isAdsPlatformAvailable } = useAds();
  const { resetPresetNotebooks, customUnits, saveCustomUnit, deleteCustomUnit, constants } = useCalculatorStore();
  const { isProPreviewEnabled, isProPreviewSupported, setProPreviewEnabled } = usePro();
  // タップ回数はレンダーに関わらない一時状態なのでrefで持つ（stateにすると連打のたびに
  // 再レンダーが走る）。タイマーも同様にrefで持ち、ウィンドウ外の連打をリセットする。
  const proPreviewTapCountRef = useRef(0);
  const proPreviewTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [customUnitSymbol, setCustomUnitSymbol] = useState("");
  const [customUnitDefinition, setCustomUnitDefinition] = useState("");
  const [customUnitError, setCustomUnitError] = useState("");
  // プリセットの計算ノートを初期状態に戻す操作は破壊的（ユーザーの編集を破棄する）ため、
  // 既存のバックアップ画面（app/(tabs)/constants.tsx）の置き換えインポートと同じく
  // ConfirmDialogで確認を挟む。
  const [pendingResetPresets, setPendingResetPresets] = useState(false);
  const [resetPresetsNotice, setResetPresetsNotice] = useState("");
  const router = useRouter();
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // 言語名はその言語自身の表記(endonym)で出す。翻訳キーを言語数の2乗で増やさずに済むし、
  // 「英語UIしか読めない状態でも自分の言語を見つけられる」ため。
  const languages = APP_LANGUAGES.map((id) => ({ id, label: LANGUAGE_META[id].endonym }));
  const systems: { id: UnitSystem; label: string }[] = [{ id: "metric", label: t("systemMetric") }, { id: "us", label: t("systemUS") }, { id: "uk", label: t("systemUK") }];
  // shortLabelは折りたたみが閉じた行の値に使う。展開したラジオでは説明的な label を出す。
  const themeOptions: { id: ThemePreference; label: string; shortLabel: string }[] = [{ id: "system", label: t("themeSystem"), shortLabel: t("themeSystemShort") }, { id: "light", label: t("themeLight"), shortLabel: t("themeLight") }, { id: "dark", label: t("themeDark"), shortLabel: t("themeDark") }];
  const measuringStandards: { id: MeasuringStandard; label: string; shortLabel: string }[] = [{ id: "metric", label: t("standardMetric"), shortLabel: t("standardMetricShort") }, { id: "us", label: t("standardUS"), shortLabel: t("standardUSShort") }, { id: "jis", label: t("standardJIS"), shortLabel: t("standardJISShort") }, { id: "au", label: t("standardAU"), shortLabel: t("standardAUShort") }];
  const textSizes: { id: ExpressionTextSize; label: string }[] = [{ id: "small", label: t("expressionTextSizeSmall") }, { id: "standard", label: t("expressionTextSizeStandard") }, { id: "large", label: t("expressionTextSizeLarge") }];
  const textSizeValue = textSizes.find((option) => option.id === expressionTextSize)?.label ?? "";
  // 折りたたみが閉じた行の右端に出す現在値。選択肢を作っている配列（上の4つ）から引く
  // ことで、翻訳を直したときにここが食い違う心配をなくす。
  const languageValue = languages.find((option) => option.id === language)?.label ?? "";
  const themeValue = themeOptions.find((option) => option.id === themePreference)?.shortLabel ?? "";
  const systemValue = systems.find((option) => option.id === unitSystem)?.label ?? "";
  const measuringStandardValue = measuringStandards.find((option) => option.id === measuringStandard)?.shortLabel ?? "";
  // 表示する桁数。10は MAX_DISPLAY_DIGITS と同じ＝従来どおり（実質「上限なし」）。
  // 0（RESULT_DIGITS_UNLIMITED）は「丸めなし」。`{count}桁` に当てはめると「0桁」になるので、
  // 専用の文言を出す。
  const resultDigitsOptions = RESULT_DIGITS_OPTIONS.map((digits) => ({
    digits,
    label: digits === RESULT_DIGITS_UNLIMITED ? t("resultDigitsUnlimited") : t("resultDigitsOption").replace("{count}", String(digits)),
  }));
  // 折りたたんだ行に出す今の値。**選択肢と同じ判定を通すこと**——素の `{count}桁` に
  // 当てはめると「丸めなし」を選んだあとの行が「0桁」になる（CodeRabbitが#81で検出）。
  const resultDigitsValue = resultDigits === RESULT_DIGITS_UNLIMITED
    ? t("resultDigitsUnlimited")
    : t("resultDigitsOption").replace("{count}", String(resultDigits));
  // 0件のときは行に値を出さない。customUnitEmptyは「まだ自作の単位はありません。」という
  // 文章で、行の値の位置に置くと狭い端末幅で「まだ自作の単位はあ…」と切れて読めなくなる
  // （仏語は42文字あり確実に切れる）。開けば同じ文章が空状態として出るので、閉じた行は
  // 値なしにしておく方が「登録が無い」ことがかえって伝わる。
  const customUnitsValue = customUnits.length ? t("customUnitCount").replace("{count}", String(customUnits.length)) : undefined;

  // isProPreviewSupportedがfalse（ネイティブ）ならsetProPreviewEnabled自体が最終ガードで
  // 何もしないが、ここでも早期returnしてタイマー登録すら行わない（ネイティブで動く余地を残さない）。
  const handleRegionTap = () => {
    if (!isProPreviewSupported) return;
    proPreviewTapCountRef.current += 1;
    if (proPreviewTapTimerRef.current) clearTimeout(proPreviewTapTimerRef.current);
    proPreviewTapTimerRef.current = setTimeout(() => { proPreviewTapCountRef.current = 0; }, PRO_PREVIEW_TAP_WINDOW_MS);
    if (proPreviewTapCountRef.current >= PRO_PREVIEW_TAP_THRESHOLD) {
      proPreviewTapCountRef.current = 0;
      setProPreviewEnabled(!isProPreviewEnabled);
    }
  };

  const confirmResetPresets = async () => {
    setPendingResetPresets(false);
    // AsyncStorageへの書き込みは失敗しうる。catchしないと未処理のPromise拒否になるうえ、
    // 完了メッセージも出ないまま「押したのに何も起きない」状態になってしまう。
    try {
      await resetPresetNotebooks();
      setResetPresetsNotice(t("resetPresetsDone"));
    } catch {
      setResetPresetsNotice(t("backupGenericError"));
    }
  };

  // エラー時は入力を消さない: ユーザーが定義式を打ち間違えた場合に、直しやすいよう
  // 入力内容をそのまま残す（symbolTaken等では記号だけ直せばよい）。保存自体
  // （AsyncStorageへの書き込み）が失敗したときも同じ方針で、入力を消さずにエラーを出す。
  const handleAddCustomUnit = async () => {
    const result = parseCustomUnit(customUnitSymbol, customUnitDefinition, {
      existingSymbols: customUnits.map((unit) => unit.symbol),
      constants,
    });
    if (result.status === "error") {
      setCustomUnitError(customUnitErrorMessage(result.code, language));
      return;
    }
    try {
      await saveCustomUnit(result.unit);
    } catch {
      setCustomUnitError(t("customUnitSaveFailed"));
      return;
    }
    setCustomUnitError("");
    setCustomUnitSymbol("");
    setCustomUnitDefinition("");
  };

  // 削除も保存と同じくAsyncStorageへの書き込みを伴うため、失敗しうる。握りつぶすと
  // 一覧からは消えて見えるのに次回起動で復活する、という食い違いになるのでエラーを出す。
  const handleDeleteCustomUnit = async (symbol: string) => {
    try {
      await deleteCustomUnit(symbol);
      setCustomUnitError("");
    } catch {
      setCustomUnitError(t("customUnitSaveFailed"));
    }
  };

  return <ScreenContainer className="px-5" containerClassName="bg-background">
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* 全項目を折りたたみに統一。閉じた行の右端に現在値を出すので、開かなくても
          「今何が選ばれているか」は分かる（iOS設定アプリの「ラベル … 現在値 ›」と同じ形）。 */}
      <SettingsSection title={t("language")} icon="globe" value={languageValue}>
        <View style={styles.options}>{languages.map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: language === option.id }} accessibilityLabel={`${t("language")}: ${option.label}`} key={option.id} onPress={() => void setLanguage(option.id)} style={({ pressed }) => [styles.option, language === option.id && styles.optionActive, pressed && styles.pressed]}><Text style={[styles.optionText, language === option.id && styles.optionTextActive]}>{option.label}</Text></Pressable>)}</View>
      </SettingsSection>
      <SettingsSection title={t("theme")} icon="paintbrush.fill" value={themeValue}>
        <Text style={styles.description}>{t("themeHint")}</Text>
        <View style={styles.options}>{themeOptions.map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: themePreference === option.id }} accessibilityLabel={`${t("theme")}: ${option.label}`} key={option.id} onPress={() => setThemePreference(option.id)} style={({ pressed }) => [styles.option, themePreference === option.id && styles.optionActive, pressed && styles.pressed]}><Text style={[styles.optionText, themePreference === option.id && styles.optionTextActive]}>{option.label}</Text></Pressable>)}</View>
      </SettingsSection>
      <SettingsSection title={t("expressionTextSize")} icon="textformat.size" value={textSizeValue}>
        <Text style={styles.description}>{t("expressionTextSizeHint")}</Text>
        <View style={styles.systemList}>
          {textSizes.map((option) => {
            const selected = expressionTextSize === option.id;
            return (
              <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={`${t("expressionTextSize")}: ${option.label}`} key={option.id} onPress={() => void setExpressionTextSize(option.id)} style={({ pressed }) => [styles.systemRow, selected && styles.systemRowActive, pressed && styles.pressed]}>
                <View style={[styles.radio, selected && styles.radioActive]}>{selected ? <View style={styles.radioInner} /> : null}</View>
                <Text style={styles.systemText}>{option.label}</Text>
                <Text style={[styles.textSizeSample, CALCULATOR_TEXT_METRICS[option.id]]}>12V</Text>
              </Pressable>
            );
          })}
        </View>
      </SettingsSection>
      <SettingsSection title={t("units")} icon="ruler.fill" value={systemValue}>
        <Text style={styles.description}>{t("systemHint")}</Text>
        <View style={styles.systemList}>{systems.map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: unitSystem === option.id }} accessibilityLabel={`${t("units")}: ${option.label}`} key={option.id} onPress={() => void setUnitSystem(option.id)} style={({ pressed }) => [styles.systemRow, unitSystem === option.id && styles.systemRowActive, pressed && styles.pressed]}><View style={[styles.radio, unitSystem === option.id && styles.radioActive]}>{unitSystem === option.id ? <View style={styles.radioInner} /> : null}</View><Text style={styles.systemText}>{option.label}</Text></Pressable>)}</View>
      </SettingsSection>
      <SettingsSection title={t("measuringStandard")} icon="cup.and.saucer.fill" value={measuringStandardValue}>
        <Text style={styles.description}>{t("measuringStandardHint")}</Text>
        <View style={styles.systemList}>{measuringStandards.map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: measuringStandard === option.id }} accessibilityLabel={`${t("measuringStandard")}: ${option.label}`} key={option.id} onPress={() => void setMeasuringStandard(option.id)} style={({ pressed }) => [styles.systemRow, measuringStandard === option.id && styles.systemRowActive, pressed && styles.pressed]}><View style={[styles.radio, measuringStandard === option.id && styles.radioActive]}>{measuringStandard === option.id ? <View style={styles.radioInner} /> : null}</View><Text style={styles.systemText}>{option.label}</Text></Pressable>)}</View>
      </SettingsSection>
      <SettingsSection title={t("resultDigits")} icon="number" value={resultDigitsValue}>
        <Text style={styles.description}>{t("resultDigitsHint")}</Text>
        <View style={styles.systemList}>{resultDigitsOptions.map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: resultDigits === option.digits }} accessibilityLabel={`${t("resultDigits")}: ${option.label}`} key={option.digits} onPress={() => void setResultDigits(option.digits)} style={({ pressed }) => [styles.systemRow, resultDigits === option.digits && styles.systemRowActive, pressed && styles.pressed]}><View style={[styles.radio, resultDigits === option.digits && styles.radioActive]}>{resultDigits === option.digits ? <View style={styles.radioInner} /> : null}</View><Text style={styles.systemText}>{option.label}</Text></Pressable>)}</View>
      </SettingsSection>
      {isAdsPlatformAvailable ? (
        <View style={styles.card}>
          <View style={styles.cardTitle}><IconSymbol name="crown.fill" size={20} color={colors.primary} /><Text style={styles.label}>{t("adsTitle")}</Text></View>
          <Text style={styles.description}>{adFree ? t("adsFreeActive") : t("adsHint")}</Text>
          {!adFree ? (
            <Pressable onPress={() => router.push("/pro")} style={({ pressed }) => [styles.upgradeButton, pressed && styles.pressed]}>
              <Text style={styles.upgradeButtonText}>{t("adsUpgrade")}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <SettingsSection title={t("customUnits")} icon="wrench.and.screwdriver.fill" value={customUnitsValue}>
        <Text style={styles.description}>{t("customUnitsHint")}</Text>
        <View style={styles.customUnitInputRow}>
          <TextInput
            value={customUnitSymbol}
            onChangeText={setCustomUnitSymbol}
            placeholder={t("customUnitSymbolPlaceholder")}
            placeholderTextColor={colors.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={t("customUnitSymbolPlaceholder")}
            style={styles.customUnitSymbolInput}
          />
          <TextInput
            value={customUnitDefinition}
            onChangeText={setCustomUnitDefinition}
            placeholder={t("customUnitDefinitionPlaceholder")}
            placeholderTextColor={colors.placeholder}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={t("customUnitDefinitionPlaceholder")}
            style={styles.customUnitDefinitionInput}
          />
        </View>
        <Pressable
          disabled={!customUnitSymbol.trim() || !customUnitDefinition.trim()}
          onPress={() => void handleAddCustomUnit()}
          style={({ pressed }) => [styles.resetButton, styles.customUnitAddButton, (!customUnitSymbol.trim() || !customUnitDefinition.trim()) && styles.customUnitAddButtonDisabled, pressed && styles.pressed]}
        >
          <Text style={styles.customUnitAddButtonText}>{t("customUnitAdd")}</Text>
        </Pressable>
        {customUnitError ? <Text style={styles.customUnitErrorText}>{customUnitError}</Text> : null}
        {customUnits.length ? (
          <View style={styles.customUnitList}>
            {customUnits.map((unit) => (
              <View key={unit.symbol} style={styles.customUnitRow}>
                <Text style={styles.customUnitRowText}>{unit.symbol} = {unit.expression}</Text>
                <Pressable
                  accessibilityLabel={`${t("customUnitDelete")}: ${unit.symbol}`}
                  onPress={() => void handleDeleteCustomUnit(unit.symbol)}
                  style={({ pressed }) => [styles.customUnitDeleteButton, pressed && styles.pressed]}
                >
                  <Text style={styles.customUnitDeleteButtonText}>{t("customUnitDelete")}</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.description}>{t("customUnitEmpty")}</Text>
        )}
      </SettingsSection>
      <SettingsSection title={t("backupSectionTitle")} icon="externaldrive.fill">
        <BackupCard />
      </SettingsSection>
      <SettingsSection title={t("resetPresetsTitle")} icon="arrow.counterclockwise">
        <Text style={styles.description}>{t("resetPresetsHint")}</Text>
        <Pressable onPress={() => setPendingResetPresets(true)} style={({ pressed }) => [styles.resetButton, pressed && styles.pressed]}>
          <Text style={styles.resetButtonText}>{t("resetPresetsButton")}</Text>
        </Pressable>
        {resetPresetsNotice ? <Text style={styles.description}>{resetPresetsNotice}</Text> : null}
      </SettingsSection>
      <GooglePlayCard note="transfer" />
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/privacy-policy")}
        style={({ pressed }) => [styles.linkRow, pressed && styles.pressed]}
      >
        <Text style={styles.linkRowText}>{t("privacyPolicy")}</Text>
        <IconSymbol name="chevron.right" size={16} color={colors.muted} />
      </Pressable>
      {/* Web限定の隠しスイッチ: この行を短時間に7回連打するとProプレビューを切り替える
          （lib/pro-preview.ts）。見た目は変えない（連打で偶然踏むのを避けるため意図的に無反応）。 */}
      <Pressable onPress={handleRegionTap} style={styles.regionCard}><Text style={styles.regionLabel}>{t("region")}</Text><Text selectable style={styles.regionValue}>{locale}</Text></Pressable>
    </ScrollView>
    <ConfirmDialog
      visible={pendingResetPresets}
      title={t("resetPresetsTitle")}
      message={t("resetPresetsConfirmMessage")}
      cancelLabel={t("cancel")}
      confirmLabel={t("resetPresetsButton")}
      destructive
      onCancel={() => setPendingResetPresets(false)}
      onConfirm={() => void confirmResetPresets()}
    />
  </ScreenContainer>;
}

const createStyles = (colors: ThemeColorPalette) => StyleSheet.create({
  // h1を撤去したので、先頭のカードが安全領域の直下に張り付かないよう上余白を広げる。
  content: { gap: 14, paddingBottom: 30, paddingTop: 16 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 18, borderWidth: 1, padding: 16 }, label: { color: colors.foreground, fontSize: 15, fontWeight: "800" }, description: { color: colors.muted, fontSize: 13, lineHeight: 20, marginTop: 7 },
  cardTitle: { alignItems: "center", flexDirection: "row", gap: 8 },
  // 言語が増えるとチップが横に溢れるため折り返す（6言語だと確実に溢れる）。
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 }, option: { alignItems: "center", backgroundColor: colors.surfaceSecondary, borderRadius: 12, flexGrow: 1, minWidth: 96, paddingHorizontal: 12, paddingVertical: 11 }, optionActive: { backgroundColor: colors.primaryFill }, optionText: { color: colors.muted, fontSize: 14, fontWeight: "700" }, optionTextActive: { color: colors.onPrimary },
  systemList: { gap: 8, marginTop: 15 }, systemRow: { alignItems: "center", borderColor: colors.border, borderRadius: 12, borderWidth: 1, flexDirection: "row", minHeight: 50, paddingHorizontal: 12 }, systemRowActive: { backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder }, systemText: { color: colors.foreground, fontSize: 14, fontWeight: "700", marginLeft: 10 }, textSizeSample: { color: colors.primary, fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }), fontWeight: "700", marginLeft: "auto" },
  radio: { alignItems: "center", borderColor: colors.placeholder, borderRadius: 10, borderWidth: 1.5, height: 20, justifyContent: "center", width: 20 }, radioActive: { borderColor: colors.primary }, radioInner: { backgroundColor: colors.primary, borderRadius: 5, height: 10, width: 10 },
  regionCard: { alignItems: "center", backgroundColor: colors.primarySurface, borderColor: colors.primaryBorder, borderRadius: 14, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 15, paddingVertical: 13 }, regionLabel: { color: colors.muted, fontSize: 12, fontWeight: "700" }, regionValue: { color: colors.primary, fontFamily: "monospace", fontSize: 13, fontWeight: "800" }, pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  linkRow: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 14, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 15, paddingVertical: 13 }, linkRowText: { color: colors.foreground, fontSize: 14, fontWeight: "700" },
  upgradeButton: { alignItems: "center", backgroundColor: colors.primaryFill, borderRadius: 12, marginTop: 14, paddingVertical: 11 }, upgradeButtonText: { color: colors.onPrimary, fontSize: 14, fontWeight: "800" },
  resetButton: { alignItems: "center", backgroundColor: colors.errorSurface, borderColor: colors.errorBorder, borderRadius: 12, borderWidth: 1, marginTop: 14, paddingVertical: 11 }, resetButtonText: { color: colors.error, fontSize: 14, fontWeight: "800" },
  customUnitInputRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  customUnitSymbolInput: { borderColor: colors.border, borderRadius: 12, borderWidth: 1, color: colors.foreground, flex: 1, fontSize: 14, paddingHorizontal: 12, paddingVertical: 10 },
  customUnitDefinitionInput: { borderColor: colors.border, borderRadius: 12, borderWidth: 1, color: colors.foreground, flex: 2, fontSize: 14, paddingHorizontal: 12, paddingVertical: 10 },
  customUnitAddButton: { backgroundColor: colors.primaryFill, borderWidth: 0 }, customUnitAddButtonDisabled: { opacity: 0.5 }, customUnitAddButtonText: { color: colors.onPrimary, fontSize: 14, fontWeight: "800" },
  customUnitErrorText: { color: colors.error, fontSize: 12, marginTop: 8 },
  customUnitList: { gap: 8, marginTop: 14 },
  customUnitRow: { alignItems: "center", borderColor: colors.border, borderRadius: 12, borderWidth: 1, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 10 },
  customUnitRowText: { color: colors.foreground, flex: 1, fontFamily: "monospace", fontSize: 13, fontWeight: "700", marginRight: 8 },
  customUnitDeleteButton: { backgroundColor: colors.surfaceSecondary, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }, customUnitDeleteButtonText: { color: colors.error, fontSize: 12, fontWeight: "700" },
});

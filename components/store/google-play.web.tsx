import { useMemo, useSyncExternalStore } from "react";
import { Image, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";

import { IconSymbol } from "@/components/ui/icon-symbol";
import { type ThemeColorPalette } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { useIsWideWeb } from "@/hooks/use-is-wide-web";
import { useGlobalSettings } from "@/lib/global-settings";
import { type AppLanguage } from "@/lib/i18n";
import { PLAY_STORE_QR_PATH, PLAY_STORE_QR_SIZE, PLAY_STORE_URL } from "@/lib/play-store";

const EN_COPY = {
  title: "UnitCalc for Android",
  body: "Free, works offline",
  link: "Get it on Google Play",
  open: "Open",
  scan: "Scan with your phone",
  transfer: "Calculations and notebooks are not synced. To move notebooks and constants, use Backup & restore.",
  dismiss: "Close",
} as const;

const COPY: Record<AppLanguage, Record<keyof typeof EN_COPY, string>> = {
  en: EN_COPY,
  ja: {
    title: "Android 版 UnitCalc",
    body: "無料・オフライン対応",
    link: "Google Play で入手",
    open: "開く",
    scan: "スマホで読み取り",
    transfer: "計算とノートは同期しません。ノートと定数は「バックアップと復元」で移せます。",
    dismiss: "閉じる",
  },
  es: {
    title: "UnitCalc para Android",
    body: "Gratis y sin conexión",
    link: "Descargar en Google Play",
    open: "Abrir",
    scan: "Escanea con el móvil",
    transfer: "Los cálculos y cuadernos no se sincronizan. Para pasar cuadernos y constantes, usa la copia de seguridad.",
    dismiss: "Cerrar",
  },
  "pt-BR": {
    title: "UnitCalc para Android",
    body: "Grátis e offline",
    link: "Baixar no Google Play",
    open: "Abrir",
    scan: "Escaneie com o celular",
    transfer: "Cálculos e cadernos não são sincronizados. Para levar cadernos e constantes, use o backup.",
    dismiss: "Fechar",
  },
  de: {
    title: "UnitCalc für Android",
    body: "Kostenlos, auch offline",
    link: "Bei Google Play laden",
    open: "Öffnen",
    scan: "Mit dem Handy scannen",
    transfer: "Berechnungen und Rechenhefte werden nicht synchronisiert. Rechenhefte und Konstanten lassen sich per Backup übertragen.",
    dismiss: "Schließen",
  },
  fr: {
    title: "UnitCalc pour Android",
    body: "Gratuit, même hors ligne",
    link: "Obtenir sur Google Play",
    open: "Ouvrir",
    scan: "À scanner",
    transfer: "Les calculs et les carnets ne sont pas synchronisés. Pour transférer carnets et constantes, utilisez la sauvegarde.",
    dismiss: "Fermer",
  },
};

export const GOOGLE_PLAY_BAR_HEIGHT = 48;

const DISMISSED_KEY = "unitcalc.google-play-bar-dismissed";
const listeners = new Set<() => void>();
// 保存できないブラウザ（プライベートモードなど）でも、開いている間は閉じたままにする。
let dismissedInMemory = false;

const isBarWanted = () => {
  if (dismissedInMemory || !/Android/i.test(navigator.userAgent)) return false;
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === null;
  } catch {
    return true;
  }
};
const dismiss = () => {
  dismissedInMemory = true;
  try {
    window.localStorage.setItem(DISMISSED_KEY, "1");
  } catch {
    // 保存できなければ、次に開いたときにまた出る。
  }
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Android のブラウザで電卓の上に出す、閉じられる帯。PC の幅ではカードを出すので使わない。 */
export const useGooglePlayBar = () => {
  const isWanted = useSyncExternalStore(subscribe, isBarWanted, () => false);
  const isWide = useIsWideWeb();
  return { dismiss, isVisible: isWanted && !isWide };
};

// react-native-web は href を渡すと <a> を描く。React Native の型には無い。
const storeLinkProps = { accessibilityRole: "link", href: PLAY_STORE_URL, hrefAttrs: { rel: "noopener", target: "_blank" } } as PressableProps;

const useStoreCopy = () => {
  const { language } = useGlobalSettings();
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return { colors, copy: COPY[language], styles };
};

const appIcon = require("@/assets/images/favicon.png");

export function GooglePlayBar({ onDismiss, style }: { onDismiss?: () => void; style?: StyleProp<ViewStyle> }) {
  const { colors, copy, styles } = useStoreCopy();
  return (
    <View style={[styles.bar, style]}>
      <Image accessibilityIgnoresInvertColors source={appIcon} style={styles.barIcon} />
      <View style={styles.text}>
        <Text numberOfLines={1} style={styles.barTitle}>{copy.title}</Text>
        <Text numberOfLines={1} style={styles.barBody}>{copy.body}</Text>
      </View>
      <Pressable {...storeLinkProps} accessibilityLabel={copy.link} style={({ pressed }) => [styles.barButton, pressed && styles.pressed]}>
        <Text style={styles.buttonText}>{copy.open}</Text>
      </Pressable>
      {onDismiss ? (
        <Pressable accessibilityLabel={copy.dismiss} accessibilityRole="button" onPress={onDismiss} style={({ pressed }) => [styles.barClose, pressed && styles.pressed]}>
          <IconSymbol color={colors.muted} name="xmark" size={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function GooglePlayButton({ style }: { style?: StyleProp<ViewStyle> }) {
  const { copy, styles } = useStoreCopy();
  return (
    <Pressable {...storeLinkProps} style={({ pressed }) => [styles.button, style, pressed && styles.pressed]}>
      <Text style={styles.buttonText}>{copy.link}</Text>
    </Pressable>
  );
}

export function GooglePlayCard({ note, style }: { note?: "transfer"; style?: StyleProp<ViewStyle> }) {
  const { copy, styles } = useStoreCopy();
  // QR は、スマホで開いている人には役に立たない。
  const showQr = useIsWideWeb();
  return (
    <View style={[styles.card, style]}>
      <View style={styles.cardMain}>
        <View style={styles.cardHeader}>
          <Image accessibilityIgnoresInvertColors source={appIcon} style={styles.cardIcon} />
          <View style={styles.text}>
            <Text style={styles.cardTitle}>{copy.title}</Text>
            <Text style={styles.cardBody}>{copy.body}</Text>
          </View>
        </View>
        {note ? <Text style={styles.cardNote}>{copy[note]}</Text> : null}
        <GooglePlayButton style={styles.cardButton} />
      </View>
      {showQr ? (
        <View style={styles.qrColumn}>
          {/* 読み取れるように、ダークテーマでも白地に黒で描く。 */}
          <View style={styles.qr}>
            <svg aria-label={copy.scan} height={QR_SIZE} role="img" shapeRendering="crispEdges" viewBox={`0 0 ${PLAY_STORE_QR_SIZE} ${PLAY_STORE_QR_SIZE}`} width={QR_SIZE}>
              <path d={PLAY_STORE_QR_PATH} fill="#000" />
            </svg>
          </View>
          <Text style={styles.qrCaption}>{copy.scan}</Text>
        </View>
      ) : null}
    </View>
  );
}

// 1マスを整数の px にして、縮小でつぶれないようにする。
const QR_SIZE = PLAY_STORE_QR_SIZE * 3;

const createStyles = (colors: ThemeColorPalette) => StyleSheet.create({
  text: { flex: 1, minWidth: 0 },
  button: { alignItems: "center", backgroundColor: colors.primaryFill, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  buttonText: { color: colors.onPrimary, fontSize: 13, fontWeight: "800", textAlign: "center" },
  pressed: { opacity: 0.72 },
  bar: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 12, borderWidth: 1, flexDirection: "row", gap: 8, height: GOOGLE_PLAY_BAR_HEIGHT - 4, marginTop: 4, paddingHorizontal: 8 },
  barIcon: { borderRadius: 7, height: 30, width: 30 },
  barTitle: { color: colors.foreground, fontSize: 12, fontWeight: "800", lineHeight: 16 },
  barBody: { color: colors.muted, fontSize: 11, lineHeight: 15 },
  barButton: { backgroundColor: colors.primaryFill, borderRadius: 14, justifyContent: "center", paddingHorizontal: 14, paddingVertical: 6 },
  barClose: { alignItems: "center", alignSelf: "stretch", justifyContent: "center", marginRight: -8, width: 40 },
  card: { alignItems: "center", backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 14, borderWidth: 1, flexDirection: "row", gap: 16, padding: 14 },
  cardMain: { flex: 1, minWidth: 0 },
  cardHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  cardIcon: { borderRadius: 9, height: 40, width: 40 },
  cardTitle: { color: colors.foreground, fontSize: 14, fontWeight: "800", lineHeight: 19 },
  cardBody: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  cardNote: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 10 },
  cardButton: { marginTop: 12 },
  qrColumn: { alignItems: "center", gap: 6, width: QR_SIZE + 24 },
  qr: { backgroundColor: "#fff", borderRadius: 8, padding: 12 },
  qrCaption: { color: colors.muted, fontSize: 11, lineHeight: 14, textAlign: "center" },
});

import type { StyleProp, ViewStyle } from "react-native";

// ストアへの案内は Web 版だけに出す。アプリの中では何も描かない（本体は google-play.web.tsx）。
export const GOOGLE_PLAY_BAR_HEIGHT = 48;

export const useGooglePlayBar = (): { dismiss: () => void; isVisible: boolean } => ({ dismiss: () => {}, isVisible: false });

export function GooglePlayBar(_props: { onDismiss?: () => void; style?: StyleProp<ViewStyle> }) {
  return null;
}

export function GooglePlayCard(_props: { note?: "transfer"; style?: StyleProp<ViewStyle> }) {
  return null;
}

export function GooglePlayButton(_props: { style?: StyleProp<ViewStyle> }) {
  return null;
}

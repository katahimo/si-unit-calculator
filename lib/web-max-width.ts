import { Platform, type ViewStyle } from "react-native";

// PCのブラウザで横長に伸びるのを防ぐ最大幅。Web だけに効かせ、アプリの表示は変えない。
export const WEB_CONTENT_MAX_WIDTH = 720;
export const WEB_CALCULATOR_MAX_WIDTH = 1100;
/** 下から出るシート。Modal は ScreenContainer の外に出るので、シートごとに指定する。 */
export const WEB_SHEET_MAX_WIDTH = 600;
/** 画面の中央に出る確認・案内。 */
export const WEB_DIALOG_MAX_WIDTH = 440;

/** 最大幅で止めて中央に寄せる。スマホ幅では何も変わらない。 */
export const webMaxWidth = (maxWidth: number): ViewStyle =>
  Platform.OS === "web" ? { alignSelf: "center", maxWidth, width: "100%" } : {};

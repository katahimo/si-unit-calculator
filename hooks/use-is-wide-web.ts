import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

const WIDE_QUERY = "(min-width: 900px)";

const subscribe = (onChange: () => void) => {
  if (Platform.OS !== "web") return () => {};
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const isWide = () => Platform.OS === "web" && window.matchMedia(WIDE_QUERY).matches;
// 静的に書き出した HTML は画面幅を知らない。useWindowDimensions で分岐すると、ハイドレーションで
// 食い違った class が直らず1カラムのまま残りうるので、サーバー側の値を別に持つ。
const isWideOnServer = () => false;

/** Web で、計算行とキーパッドを横に並べられる幅があるか。 */
export const useIsWideWeb = () => useSyncExternalStore(subscribe, isWide, isWideOnServer);

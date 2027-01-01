import { useRef } from "react";
import { Platform, View, type ViewProps } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { useColors } from "@/hooks/use-colors";
import { cn } from "@/lib/utils";
import { WEB_CONTENT_MAX_WIDTH, webMaxWidth } from "@/lib/web-max-width";

// 中央に寄せた中身の左右の余白でも、ホイールで中身をスクロールできるようにする（Web だけ）。
// Modal のイベントも React の親子関係でここへ届くので、DOM 上でこの画面の中にあるものだけを扱う。
const scrollFromMargin = (event: WheelEvent, screen: HTMLElement, content: HTMLElement | null) => {
  const target = event.target as Node;
  // Ctrl + ホイールはブラウザの拡大・縮小。
  if (event.ctrlKey || !content || content.contains(target) || !screen.contains(target)) return;
  const scroller = Array.from(content.querySelectorAll<HTMLElement>("div")).find(
    (element) => element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY),
  );
  // Firefox は行単位（deltaMode 1）で届くことがある。
  scroller?.scrollBy({ top: event.deltaY * (event.deltaMode === 1 ? 16 : 1) });
};

export interface ScreenContainerProps extends ViewProps {
  /**
   * SafeArea edges to apply. Defaults to ["top", "left", "right"].
   * Bottom is typically handled by Tab Bar.
   */
  edges?: Edge[];
  /**
   * Tailwind className for the content area.
   */
  className?: string;
  /**
   * Additional className for the outer container (background layer).
   */
  containerClassName?: string;
  /**
   * Additional className for the SafeAreaView (content layer).
   */
  safeAreaClassName?: string;
  /**
   * Overrides the outer container's background color (defaults to the current theme's
   * background). Use this instead of a `bg-*` class in containerClassName: NativeWind's
   * CSS variables don't reliably update on native when the color scheme changes.
   */
  backgroundColor?: string;
  /** Web での中身の最大幅。背景は画面いっぱいに敷いたまま、中身だけを中央に寄せる。 */
  webContentMaxWidth?: number;
}

/**
 * A container component that properly handles SafeArea and background colors.
 *
 * The outer View extends to full screen (including status bar area) with the background color,
 * while the inner SafeAreaView ensures content is within safe bounds.
 *
 * Usage:
 * ```tsx
 * <ScreenContainer className="p-4">
 *   <Text className="text-2xl font-bold text-foreground">
 *     Welcome
 *   </Text>
 * </ScreenContainer>
 * ```
 */
export function ScreenContainer({
  children,
  edges = ["top", "left", "right"],
  className,
  containerClassName,
  safeAreaClassName,
  backgroundColor,
  webContentMaxWidth = WEB_CONTENT_MAX_WIDTH,
  style,
  ...props
}: ScreenContainerProps) {
  const colors = useColors();
  const contentRef = useRef<View>(null);
  // onWheel は react-native-web だけが受け取る props で、React Native の型には無い。
  const wheelProps = Platform.OS === "web"
    ? { onWheel: (event: { currentTarget: HTMLElement; nativeEvent: WheelEvent }) => scrollFromMargin(event.nativeEvent, event.currentTarget, contentRef.current as unknown as HTMLElement | null) }
    : null;
  return (
    <View
      className={cn(
        "flex-1",
        containerClassName
      )}
      // NativeWindのCSS変数(bg-background)はネイティブでダークモード切替時に反映されない
      // ことがあるため、確実に効くJSベースの色（useColors）を既定値にする。呼び出し元は
      // containerClassNameのbg-*ではなくbackgroundColorで上書きすること。
      style={{ backgroundColor: backgroundColor ?? colors.background }}
      {...wheelProps}
      {...props}
    >
      <SafeAreaView
        edges={edges}
        className={cn("flex-1", safeAreaClassName)}
        style={style}
      >
        <View ref={contentRef} className={cn("flex-1", className)} style={webMaxWidth(webContentMaxWidth)}>{children}</View>
      </SafeAreaView>
    </View>
  );
}

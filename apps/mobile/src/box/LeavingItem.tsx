// 새 일정이 떨어지기 직전에 흐려지며 사라지는 점선 물건.
import { Animated, StyleSheet } from "react-native";
import { useAppTheme } from "@/theme/ThemeProvider";
import { LEFT_IMAGES } from "./object-images";
import type { PlacedItem } from "./pile";

/** 떨어지는 물건이 닿기 전에 다 사라지는 시간(초) */
const FADE = 0.28;

export function LeavingItem({ item, clock }: { item: PlacedItem; clock: Animated.Value }) {
  const { colors } = useAppTheme();
  const { width, height, x, y, angle } = item;
  const gone = (outputRange: [number, number]) =>
    clock.interpolate({ inputRange: [0, FADE], outputRange, extrapolate: "clamp" });
  return (
    <Animated.Image
      source={LEFT_IMAGES[item.object === "coffee" ? "coffee" : "chicken"]}
      resizeMode="stretch"
      tintColor={colors.primary}
      style={[
        styles.item,
        {
          width,
          height,
          opacity: gone([1, 0]),
          transform: [
            { translateX: x - width / 2 },
            { translateY: y - height / 2 },
            { rotate: `${angle.toFixed(4)}rad` },
            { scale: gone([1, 0.8]) },
          ],
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({ item: { position: "absolute", left: 0, top: 0 } });

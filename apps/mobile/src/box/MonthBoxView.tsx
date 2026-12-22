// '이번 달 상자' 그림. 물건을 떨어뜨려 쌓고, 누른 물건을 알려 준다.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  useAnimatedValue,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import type { BoxItem } from "@planny/core/month-box";
import { useAppTheme } from "@/theme/ThemeProvider";
import { LeavingItem } from "./LeavingItem";
import { PileItemView } from "./PileItemView";
import { itemAt, type PileSize, type PlacedItem } from "./pile";
import { usePile } from "./usePile";

export interface MonthBoxViewProps {
  items: BoxItem[];
  capacity: number;
  /** 이미 쌓여 있는 물건 (일정 추가 화면) */
  resting?: PlacedItem[];
  perWon?: number;
  /** 새 물건에 자리를 내주고 사라지는 점선 물건 (일정 추가 화면) */
  leaving?: PlacedItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** 남는 돈 물건을 진짜 물건으로 보여 줄지 */
  eaten: boolean;
  /** false면 새로 쌓지 않고 기다린다 (화면이 가려져 있을 때) */
  active: boolean;
  reduceMotion: boolean | null;
  /** 예산을 넘긴 상자인지. 넘겼으면 물건이 예산 선 위로 올라온다 */
  over?: boolean;
  accessibilityLabel: string;
  accessibilityValue: string;
  /** 다 쌓였거나 새로 쌓기 시작했을 때 */
  onStackedChange?: (stacked: boolean) => void;
  onPlaced?: (placed: { items: PlacedItem[]; perWon: number }) => void;
  style?: StyleProp<ViewStyle>;
}

const baseId = (id: string) => id.split("#")[0];

/** 예산을 넘겼을 때 선 위로 보여 줄 높이 */
const OVERFLOW = 28;

export function MonthBoxView({
  items,
  capacity,
  resting,
  perWon,
  leaving,
  selectedId,
  onSelect,
  eaten,
  active,
  reduceMotion,
  over = false,
  accessibilityLabel,
  accessibilityValue,
  onStackedChange,
  onPlaced,
  style,
}: MonthBoxViewProps) {
  const { colors } = useAppTheme();
  const [size, setSize] = useState<PileSize | null>(null);
  const clock = useAnimatedValue(0);
  const played = useRef<string | null>(null);

  const result = usePile({ size, capacity, items, resting, perWon, over, enabled: active && reduceMotion !== null });

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((prev) =>
      prev && Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1 ? prev : { width, height },
    );
  };

  // 새로 쌓을 때 다 쌓인 모습이 한 장면 스치지 않게, 화면에 그리기 전에 시계를 되돌린다
  useLayoutEffect(() => {
    if (!result || played.current === result.key) return;
    played.current = result.key;
    const { duration } = result.pile;
    onPlaced?.({ items: result.pile.items, perWon: result.pile.areaPerWon });
    if (reduceMotion) {
      onStackedChange?.(true);
      return;
    }
    onStackedChange?.(false);
    clock.setValue(0);
    Animated.timing(clock, {
      toValue: duration,
      duration: duration * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onStackedChange?.(true);
    });
  }, [clock, onPlaced, onStackedChange, reduceMotion, result]);

  const overflow = over ? OVERFLOW : 0;
  const placed = useMemo(() => result?.pile.items ?? [], [result]);

  const onPress = (event: GestureResponderEvent) => {
    const { locationX, locationY } = event.nativeEvent;
    const hit = itemAt(placed, locationX, locationY);
    if (hit) onSelect(hit.id);
  };

  const moveSelection = (diff: number) => {
    if (placed.length === 0) return;
    const index = placed.findIndex((i) => i.id === selectedId);
    onSelect(placed[(index + diff + placed.length) % placed.length].id);
  };

  return (
    <Pressable
      onLayout={onLayout}
      onPress={onPress}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint="위아래로 쓸어 넘기면 물건을 하나씩 볼 수 있어요"
      accessibilityValue={{ text: accessibilityValue }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => moveSelection(event.nativeEvent.actionName === "increment" ? 1 : -1)}
      style={[
        styles.box,
        { backgroundImage: `linear-gradient(to bottom, ${colors.surface}, ${colors["surface-2"]})` },
        style,
      ]}
    >
      <View pointerEvents="none" style={[styles.clip, { top: -overflow }]}>
        <View style={[styles.stage, { top: overflow }]}>
          {result && !reduceMotion && leaving?.map((item) => <LeavingItem key={item.id} item={item} clock={clock} />)}
          {placed.map((item) => (
            <PileItemView
              key={item.id}
              item={item}
              clock={clock}
              // 큰 지출은 여러 개로 나눠 그리므로, 하나를 고르면 나머지 조각도 함께 고른 것으로 본다
              selected={selectedId !== null && baseId(item.id) === baseId(selectedId)}
              eaten={eaten}
              order={item.kind === "left" ? Number(item.id.split("_")[1]) : 0}
              reduceMotion={reduceMotion === true}
            />
          ))}
        </View>
        {/* 선 위로 넘친 물건이 문구 바로 밑에서 뚝 잘리지 않고 흐려지게 */}
        {over && (
          <View
            style={[
              styles.fade,
              { height: overflow, backgroundImage: `linear-gradient(to bottom, ${colors.page}, ${colors.page}00)` },
            ]}
          />
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1 },
  clip: { position: "absolute", left: 0, right: 0, bottom: 0, overflow: "hidden" },
  fade: { position: "absolute", left: 0, right: 0, top: 0 },
  stage: { position: "absolute", left: 0, right: 0, bottom: 0 },
});

// 일정 추가 화면의 상자. 지금까지 쌓인 물건 위에 새 일정만 떨어뜨리고, 줄어든 만큼 점선 물건이 사라진다.
import { NEW_EVENT_ID, planEventDrop, type MonthBox } from "@planny/core/month-box";
import { useMemo, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { MonthBoxView } from "./MonthBoxView";
import { itemSize, makeRoom, type PileSize } from "./pile";
import { usePile } from "./usePile";

export interface EventDropBoxProps {
  before: MonthBox;
  after: MonthBox;
  active: boolean;
  reduceMotion: boolean | null;
  /** 화면을 읽어 주는 기능에 들려줄 설명 */
  label: string;
  style?: StyleProp<ViewStyle>;
}

export function EventDropBox({ before, after, active, reduceMotion, label, style }: EventDropBoxProps) {
  const [size, setSize] = useState<PileSize | null>(null);
  const plan = useMemo(() => planEventDrop(before, after), [after, before]);
  const base = usePile({ size, capacity: before.capacity, items: before.items, enabled: active && plan !== null });

  const drop = useMemo(() => {
    if (!size || !plan || !base || base.items !== before.items) return null;
    const perWon = base.pile.areaPerWon;
    const [event] = plan.falling;
    const span = itemSize(event.object, event.weight, perWon).width;
    return { ...makeRoom(base.pile.items, plan.keepLeft, span, size.width), perWon };
  }, [base, before.items, plan, size]);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      // 구경만 하는 상자라, 누르거나 밀면 화면 스크롤로 넘긴다
      pointerEvents="none"
      onLayout={({ nativeEvent: { layout } }) =>
        setSize((prev) =>
          prev && Math.abs(prev.width - layout.width) < 1 && Math.abs(prev.height - layout.height) < 1
            ? prev
            : { width: layout.width, height: layout.height },
        )
      }
      style={[styles.box, style]}
    >
      <MonthBoxView
        items={plan ? plan.falling : after.items}
        capacity={after.capacity}
        resting={drop?.resting}
        perWon={drop?.perWon}
        leaving={drop?.leaving}
        selectedId={NEW_EVENT_ID}
        onSelect={noop}
        eaten={false}
        active={active && (plan === null || drop !== null)}
        reduceMotion={reduceMotion}
        over={after.balance < 0}
        accessibilityLabel={label}
        accessibilityValue=""
      />
    </View>
  );
}

function noop() {}

const styles = StyleSheet.create({ box: { overflow: "visible" } });

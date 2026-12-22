// 지출이나 예상 항목을 물건으로 나란히 놓는다. 상자처럼 그림 넓이가 금액에 비례한다.
import type { BoxObject } from "@planny/core/month-box";
import { formatWon } from "@planny/core/format";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { AppText } from "@/components/AppText";
import { OBJECT_IMAGES } from "./object-images";
import { itemSize } from "./pile";

export interface ObjectRowItem {
  key: string;
  object: BoxObject;
  label: string;
  amount: number;
  /** 아직 쓰지 않은 돈이면 금액 앞에 '예상'을 붙인다 */
  expected?: boolean;
  hint?: string;
  onPress?: () => void;
}

/** 가장 큰 물건의 긴 쪽 길이와, 작아도 알아볼 수 있는 길이 */
const LARGEST = 112;
const SMALLEST = 40;

function sizeOf(object: BoxObject, amount: number, largest: number) {
  const { width, height } = itemSize(object, 1, 1);
  const scale = (Math.sqrt(Math.max(amount, 0) / Math.max(largest, 1)) * LARGEST) / Math.max(width, height);
  const fit = Math.max(scale, SMALLEST / Math.max(width, height));
  return { width: width * fit, height: height * fit };
}

export function ObjectRow({ items, inset = 22 }: { items: ObjectRowItem[]; inset?: number }) {
  const largest = Math.max(...items.map((i) => i.amount));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.row, { paddingHorizontal: inset }]}
    >
      {items.map((item) => (
        <Pressable
          key={item.key}
          onPress={item.onPress}
          disabled={!item.onPress}
          accessibilityRole={item.onPress ? "button" : "text"}
          accessibilityLabel={`${item.label} ${item.expected ? "예상 " : ""}${formatWon(item.amount)}`}
          accessibilityHint={item.hint}
          style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        >
          <View style={styles.picture}>
            <Image
              source={OBJECT_IMAGES[item.object].color}
              resizeMode="stretch"
              fadeDuration={0}
              style={sizeOf(item.object, item.amount, largest)}
            />
          </View>
          <AppText size={15} tone="ink-2" numberOfLines={1}>
            {item.label}
          </AppText>
          <AppText weight="bold" size={16}>
            {item.expected ? "예상 " : ""}
            {formatWon(item.amount)}
          </AppText>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 18, alignItems: "flex-end" },
  item: { minWidth: 72, maxWidth: 140, gap: 2 },
  pressed: { opacity: 0.7 },
  picture: { minHeight: 56, justifyContent: "flex-end", marginBottom: 8 },
});

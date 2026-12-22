// 가로 점선. borderStyle: "dashed"는 한쪽 테두리에만 쓰면 iOS에서 그려지지 않아 조각을 늘어놓는다.
import { StyleSheet, View } from "react-native";

export function DashedLine({ color }: { color: string }) {
  return (
    <View style={styles.line} accessible={false}>
      {Array.from({ length: 80 }, (_, i) => (
        <View key={i} style={[styles.dash, { backgroundColor: color }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", height: 2, overflow: "hidden", gap: 5 },
  dash: { width: 9, height: 2, flexShrink: 0 },
});

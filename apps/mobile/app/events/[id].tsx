import { useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useAppTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.page }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          일정 상세 화면 자리
        </AppText>
        <AppText size={13} tone="muted">
          요청된 일정 ID: {id ?? "-"}
        </AppText>
        <AppText size={14} tone="ink-2" style={styles.body}>
          다음 단계에서 일정 수정과 예상·실제 지출 비교 기능이 이 화면에 연결돼요.
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 8,
  },
  body: {
    lineHeight: 21,
  },
});

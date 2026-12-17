import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";

export default function AddEventScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { backgroundColor: colors.page, paddingTop: insets.top + 16 }]}>
      <AppText weight="bold" size={24}>
        일정 추가
      </AppText>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <View style={[styles.aiTag, { backgroundColor: colors["surface-2"] }]}>
          <AppText weight="semibold" size={12} tone="ai">
            AI 예상 지출 준비 중
          </AppText>
        </View>
        <AppText weight="semibold" size={16}>
          다음 단계에서 일정 입력과 예상 지출 화면이 들어와요
        </AppText>
        <AppText size={14} tone="ink-2" style={styles.body}>
          로그인한 사용자는 AI로, 비로그인 사용자는 기기 안 규칙 기반으로 일정 예상 지출을 계산하게
          연결될 예정이에요.
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 20,
    gap: 16,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  aiTag: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  body: {
    lineHeight: 21,
  },
});

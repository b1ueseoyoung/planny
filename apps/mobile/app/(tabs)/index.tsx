import { formatDateKo, formatMonthKo, monthKey, todayISO } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { Link } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";

export default function HomeScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const today = todayISO();
  const currentMonth = formatMonthKo(monthKey(today));

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.page }]}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
    >
      <View style={styles.header}>
        <AppText weight="bold" size={24}>
          {currentMonth}
        </AppText>
        <View style={[styles.badge, { backgroundColor: colors["primary-soft"] }]}>
          <AppText weight="semibold" size={12} tone="primary">
            오늘 · {formatDateKo(today)}
          </AppText>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="medium" size={13} tone="muted">
          예상 남은 생활비 (공용 로직 연결 확인)
        </AppText>
        <AppText weight="bold" size={28} style={styles.amount}>
          {formatWon(1_200_000)}
        </AppText>
        <View style={styles.seriesRow}>
          <View style={[styles.pill, { backgroundColor: colors["surface-2"] }]}>
            <View style={[styles.dot, { backgroundColor: colors.primary }]} />
            <AppText size={12} tone="ink-2">
              쓴 돈
            </AppText>
          </View>
          <View style={[styles.pill, { backgroundColor: colors["surface-2"] }]}>
            <View style={[styles.dot, { backgroundColor: colors["series-2"] }]} />
            <AppText size={12} tone="ink-2">
              예정 일정
            </AppText>
          </View>
          <View style={[styles.pill, { backgroundColor: colors["surface-2"] }]}>
            <View style={[styles.dot, { backgroundColor: colors["series-3"] }]} />
            <AppText size={12} tone="ink-2">
              남은 예산
            </AppText>
          </View>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          Planny 모바일 앱 뼈대가 준비됐어요
        </AppText>
        <AppText size={14} tone="ink-2" style={styles.body}>
          Expo 58, Expo Router 하단 탭, Wanted Sans 글꼴, 웹 globals.css와 같은 다크·라이트 색상 토큰,
          그리고 @planny/core 공용 로직 연결까지 확인된 상태예요.
        </AppText>
        <Link href="/events/preview" asChild>
          <Pressable style={[styles.button, { backgroundColor: colors["primary-fill"] }]}>
            <AppText weight="semibold" size={14} tone="on-primary">
              일정 상세 화면 이동 확인
            </AppText>
          </Pressable>
        </Link>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  amount: {
    letterSpacing: -0.5,
  },
  seriesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 4,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  body: {
    lineHeight: 21,
  },
  button: {
    marginTop: 6,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
});

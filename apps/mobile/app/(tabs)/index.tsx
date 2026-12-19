import { formatDateKo, formatMonthKo, monthKey } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { useAppData } from "@planny/store";
import { Link } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";

export default function HomeScreen() {
  const { data, today, auth } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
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
        <View style={styles.cardHeader}>
          <AppText weight="medium" size={13} tone="muted">
            {data.userName}님의 한 달 생활비 예산
          </AppText>
          <View style={[styles.statusPill, { backgroundColor: colors["surface-2"] }]}>
            <AppText size={11} tone={auth.authenticated ? "good" : "ink-2"}>
              {auth.loading ? "확인 중" : auth.authenticated ? "동기화 중" : "기기 저장"}
            </AppText>
          </View>
        </View>
        <AppText weight="bold" size={28} style={styles.amount}>
          {formatWon(data.budget)}
        </AppText>
        <View style={styles.seriesRow}>
          <View style={[styles.pill, { backgroundColor: colors["surface-2"] }]}>
            <View style={[styles.dot, { backgroundColor: colors.primary }]} />
            <AppText size={12} tone="ink-2">
              지출 {data.transactions.length}건
            </AppText>
          </View>
          <View style={[styles.pill, { backgroundColor: colors["surface-2"] }]}>
            <View style={[styles.dot, { backgroundColor: colors["series-2"] }]} />
            <AppText size={12} tone="ink-2">
              일정 {data.events.length}건
            </AppText>
          </View>
          <View style={[styles.pill, { backgroundColor: colors["surface-2"] }]}>
            <View style={[styles.dot, { backgroundColor: colors["series-3"] }]} />
            <AppText size={12} tone="ink-2">
              SQLite 저장
            </AppText>
          </View>
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          기기 저장소와 로그인이 연결됐어요
        </AppText>
        <AppText size={14} tone="ink-2" style={styles.body}>
          로그인하지 않아도 일정·지출·예산이 SQLite에 저장되며, 로그인하면 액세스·리프레시 토큰은
          expo-secure-store에 안전하게 보관돼요.
        </AppText>
        <View style={styles.buttonRow}>
          <Link href="/auth" asChild>
            <Pressable style={[styles.button, { backgroundColor: colors["primary-fill"] }]}>
              <AppText weight="semibold" size={14} tone="on-primary">
                {auth.authenticated ? "계정 전환" : "로그인 · 회원가입"}
              </AppText>
            </Pressable>
          </Link>
          <Link href="/events/preview" asChild>
            <Pressable
              style={[
                styles.button,
                styles.secondaryButton,
                { backgroundColor: colors["surface-2"], borderColor: colors.line },
              ]}
            >
              <AppText weight="semibold" size={14}>
                일정 상세 확인
              </AppText>
            </Pressable>
          </Link>
        </View>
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
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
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
  buttonRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 6,
  },
  button: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  secondaryButton: {
    borderWidth: 1,
  },
});

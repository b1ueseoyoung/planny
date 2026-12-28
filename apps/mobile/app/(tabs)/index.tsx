// 홈: 이번 달 상자. 한 달 예산이 상자 크기이고, 쓴 돈과 앞으로 쓸 돈이 물건으로 쌓인다.
import { Ionicons } from "@expo/vector-icons";
import { monthKey, parseISODate } from "@planny/core/date";
import { computeMonthForecast } from "@planny/core/forecast";
import { formatCompact, formatWon } from "@planny/core/format";
import { boxMessages, buildMonthBox, defaultBoxItem, treatText, type BoxItem } from "@planny/core/month-box";
import { useAppData } from "@planny/store";
import { useIsFocused, usePathname, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BoxHeadline } from "@/box/BoxHeadline";
import { MonthBoxView } from "@/box/MonthBoxView";
import { AppText } from "@/components/AppText";
import { DashedLine } from "@/components/DashedLine";
import { ExpenseEditorModal } from "@/components/ExpenseEditorModal";
import { OnboardingModal } from "@/components/OnboardingModal";
import { usePaymentInbox } from "@/hooks/usePaymentInbox";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useAppTheme } from "@/theme/ThemeProvider";

/** 금액 문구와 치킨 문구가 바뀌는 간격 */
const MESSAGE_MS = 5000;

export default function BoxScreen() {
  const { data, today, fixedExpenses, savedGoals, monthlyBudgets, dailyBaseline, onboarded, auth, addTransaction } =
    useAppData();
  const { items: pendingPayments } = usePaymentInbox();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const focused = useIsFocused();
  const reduceMotion = useReduceMotion();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messageIndex, setMessageIndex] = useState(0);
  const [stacked, setStacked] = useState(false);
  const [expenseModalVisible, setExpenseModalVisible] = useState(false);

  const month = monthKey(today);
  // 웹 홈과 같은 @planny/core 공식과 옵션으로 계산해 웹·앱 금액이 1원도 어긋나지 않게 한다
  const forecast = useMemo(
    () =>
      computeMonthForecast(data, month, today, {
        fixedExpenses,
        adjustments: savedGoals[month],
        monthlyBudgets,
        dailyBaseline,
      }),
    [dailyBaseline, data, fixedExpenses, month, monthlyBudgets, savedGoals, today],
  );
  const box = useMemo(
    () => buildMonthBox(data, forecast, today, { fixedExpenses }),
    [data, fixedExpenses, forecast, today],
  );
  const messages = useMemo(() => boxMessages(data, forecast), [data, forecast]);

  const index = Math.min(messageIndex, messages.length - 1);
  const over = box.balance < 0;
  const monthNumber = parseISODate(today).m;

  // 다 쌓인 뒤부터 문구가 번갈아 바뀐다. 움직임 줄이기를 켠 기기에서는 눌러야 넘어간다
  useEffect(() => {
    if (!stacked || !focused || reduceMotion !== false || messages.length < 2) return;
    const timer = setTimeout(() => setMessageIndex((prev) => (prev + 1) % messages.length), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [focused, index, messages.length, reduceMotion, stacked]);

  const selected = box.items.find((i) => i.id === selectedId) ?? null;
  // 남는 돈만 있는 상자는 아직 아무것도 적지 않은 상태라, 첫 지출을 적는 버튼을 보여 준다
  const blank = box.items.every((i) => i.kind === "left");
  const shown = selected ?? (blank ? null : defaultBoxItem(box.items));
  const label = shown ? itemLabel(shown, monthNumber) : null;
  const canOpen = shown !== null && shown.kind !== "left" && (shown.eventId !== undefined || shown.date !== null);

  const openShown = () => {
    if (!shown) {
      setExpenseModalVisible(true);
      return;
    }
    if (shown.eventId) router.push({ pathname: "/events/[id]", params: { id: shown.eventId } });
    else if (shown.date) router.navigate({ pathname: "/calendar", params: { date: shown.date } });
  };

  const summary = [
    `${monthNumber}월 상자`,
    `쓴 돈 ${formatWon(forecast.spent)}`,
    `앞으로 쓸 돈 ${formatWon(forecast.routineProjected + forecast.eventsProjected)}`,
    over
      ? `모자란 돈 ${formatWon(-box.balance)}`
      : `남는 돈 ${formatWon(box.balance)}${box.treat ? `, ${treatText(box.treat)} 값` : ""}`,
  ].join(", ");

  return (
    <View style={[styles.container, { backgroundColor: colors.page, paddingTop: insets.top + 10 }]}>
      <View style={styles.top}>
        <AppText weight="bold" size={17}>
          {monthNumber}월
        </AppText>
        <Pressable
          onPress={() => router.navigate("/settings")}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityHint="설정에서 예산을 바꿔요"
          style={styles.budget}
        >
          <AppText weight="medium" size={15} tone="ink-2">
            예산 {formatCompact(forecast.budget)}원
          </AppText>
        </Pressable>
        <Pressable onPress={() => setExpenseModalVisible(true)} hitSlop={12} accessibilityRole="button">
          <AppText weight="bold" size={15} tone="primary">
            지출 적기
          </AppText>
        </Pressable>
      </View>

      <BoxHeadline
        messages={messages}
        index={index}
        over={over}
        onNext={() => setMessageIndex((prev) => (prev + 1) % messages.length)}
      />

      <View style={styles.askRow}>
        <Pressable
          onPress={() => router.push("/chat")}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityHint="AI에게 이번 달 예산과 소비를 물어봐요"
          style={({ pressed }) => [styles.askButton, pressed && styles.askPressed]}
        >
          <Ionicons name="sparkles" size={14} color={colors.ai} />
          <AppText weight="semibold" size={14} tone="ai">
            왜 그런지 물어보기
          </AppText>
          <Ionicons name="chevron-forward" size={14} color={colors.ai} />
        </Pressable>

        {pendingPayments.length > 0 && (
          <Pressable
            onPress={() => router.push("/payment-inbox")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityHint="결제 알림에서 감지된 지출을 확인해요"
            style={({ pressed }) => [
              styles.pendingBadge,
              { backgroundColor: colors["primary-soft"], opacity: pressed ? 0.75 : 1 },
            ]}
          >
            <AppText weight="bold" size={13} tone="primary">
              확인할 결제 {pendingPayments.length}건
            </AppText>
            <Ionicons name="chevron-forward" size={13} color={colors.primary} />
          </Pressable>
        )}
      </View>

      <DashedLine color={over ? colors.critical : colors["ink-2"]} />
      <View style={styles.boxArea}>
        <MonthBoxView
          items={box.items}
          capacity={box.capacity}
          selectedId={selectedId}
          onSelect={(id) => setSelectedId((prev) => (prev === id ? null : id))}
          eaten={index === 1 && box.treat !== null && !over}
          active={focused && onboarded}
          reduceMotion={reduceMotion}
          over={over}
          onStackedChange={setStacked}
          accessibilityLabel={summary}
          accessibilityValue={label ? `${label.title} ${label.amount}` : ""}
        />
        <View pointerEvents="none" style={styles.legend}>
          <BoxLegend
            over={over}
            treat={box.treat !== null}
            later={box.items.some((i) => i.kind !== "spent" && i.kind !== "left")}
          />
        </View>
      </View>

      <Pressable
        onPress={openShown}
        disabled={!canOpen && shown !== null}
        accessibilityRole="button"
        accessibilityLabel={label ? `${label.title} ${label.amount}` : "첫 지출 적기"}
        style={({ pressed }) => [styles.bar, { backgroundColor: colors["primary-fill"], opacity: pressed ? 0.85 : 1 }]}
      >
        <AppText weight="medium" size={17} tone="on-primary" numberOfLines={1} style={styles.barTitle}>
          {label ? label.title : "첫 지출을 적으면 여기에 쌓여요"}
        </AppText>
        <AppText weight="bold" size={17} tone="on-primary">
          {label ? label.amount : "적기"}
        </AppText>
        {(canOpen || !shown) && <Ionicons name="chevron-forward" size={17} color={colors["on-primary"]} />}
      </Pressable>

      <ExpenseEditorModal
        visible={expenseModalVisible}
        defaultDate={today}
        onClose={() => setExpenseModalVisible(false)}
        onSave={addTransaction}
      />
      {/* 안내 창은 모든 화면 위에 뜬다. 로그인 화면이 열린 동안 닫아 두지 않으면 로그인 화면이 그 뒤에 가려진다 */}
      <OnboardingModal
        visible={!onboarded && !auth.loading && pathname !== "/auth"}
        onPressLogin={() => router.push("/auth")}
      />
    </View>
  );
}

function itemLabel(item: BoxItem, month: number): { title: string; amount: string } {
  if (item.kind === "left") return { title: `${month}월 말에 남는 돈`, amount: formatWon(item.amount) };
  const day = item.date && item.kind !== "routine" ? `${parseISODate(item.date).d}일 ` : "";
  return {
    title: `${day}${item.title}`,
    amount: `${item.kind === "spent" ? "" : "예상 "}${formatWon(item.amount)}`,
  };
}

/** 그림을 처음 보는 사람을 위한 한 줄 설명 */
function BoxLegend({ over, treat, later }: { over: boolean; treat: boolean; later: boolean }) {
  const line = (rest: string) => (
    <AppText size={14} tone="ink-2">
      <AppText weight="bold" size={14} tone={over ? "critical" : "primary"}>
        점선
      </AppText>
      {rest}
    </AppText>
  );
  const laterText = "흐린 물건은 앞으로 쓸 돈이에요";
  if (over) return line(later ? `이 예산이에요. ${laterText}` : "이 예산이에요");
  if (treat) return line(later ? `은 남는 돈, ${laterText}` : "은 남는 돈이에요");
  if (!later) return null;
  return (
    <AppText size={14} tone="ink-2">
      {laterText}
    </AppText>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 22,
  },
  budget: { flex: 1 },
  askRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 22,
    paddingBottom: 10,
  },
  askButton: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 4 },
  askPressed: { opacity: 0.7 },
  pendingBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  boxArea: { flex: 1 },
  legend: { position: "absolute", left: 22, right: 22, top: 8 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 52,
    paddingHorizontal: 22,
    paddingVertical: 12,
  },
  barTitle: { flex: 1 },
});

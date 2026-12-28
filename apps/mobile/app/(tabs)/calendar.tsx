// 달력: 한 달의 하루하루와 고른 날에 쓴 돈, 쓸 돈, 다가오는 지출.
import { Ionicons } from "@expo/vector-icons";
import { addMonths, dayLineKo, isSupportedDate, monthKey, monthStart, parseISODate } from "@planny/core/date";
import { computeMonthForecast, dailySpend, eventCost } from "@planny/core/forecast";
import { formatWon } from "@planny/core/format";
import { upcomingPayments, weekLabelKo, weekRange, weekSummary } from "@planny/core/home-summary";
import { dayBoxItems, objectForEvent, objectForSpend } from "@planny/core/month-box";
import type { ISODate, MonthForecast, Transaction } from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ObjectImage } from "@/box/ObjectImage";
import { ObjectRow, type ObjectRowItem } from "@/box/ObjectRow";
import { AppText } from "@/components/AppText";
import { CalendarSection } from "@/components/CalendarSection";
import { DisplayText } from "@/components/DisplayText";
import { ExpenseEditorModal, type ExpenseDraft } from "@/components/ExpenseEditorModal";
import { WideButton } from "@/components/form";
import { useAppTheme } from "@/theme/ThemeProvider";

export default function CalendarScreen() {
  const {
    data,
    today,
    fixedExpenses,
    savedGoals,
    monthlyBudgets,
    dailyBaseline,
    addTransaction,
    updateTransaction,
    removeTransaction,
  } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { date: dateParam } = useLocalSearchParams<{ date?: string }>();

  const thisWeek = weekRange(today);
  const [expanded, setExpanded] = useState(true);
  const [month, setMonth] = useState(() => monthKey(today));
  const [selected, setSelected] = useState<ISODate>(today);
  const [lastDateParam, setLastDateParam] = useState<string | undefined>(undefined);
  const [expenseModalVisible, setExpenseModalVisible] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // 상자에서 물건을 눌러 넘어오면 그날을 펼친다
  if (dateParam !== lastDateParam) {
    setLastDateParam(dateParam);
    if (isSupportedDate(dateParam)) {
      setSelected(dateParam);
      setMonth(monthKey(dateParam));
      setExpanded(true);
    }
  }

  const activeGoal = savedGoals[month];
  const currentMonthGoal = savedGoals[monthKey(today)];

  // 웹 HomeScreen.tsx와 정확히 같은 @planny/core 공식과 옵션으로 계산해 웹·앱 금액이 1원도 어긋나지 않게 한다
  const forecast = useMemo(
    () =>
      computeMonthForecast(data, month, today, {
        fixedExpenses,
        adjustments: activeGoal,
        monthlyBudgets,
        dailyBaseline,
      }),
    [activeGoal, dailyBaseline, data, fixedExpenses, month, monthlyBudgets, today],
  );

  const week = useMemo(
    () => weekSummary(data, today, fixedExpenses, currentMonthGoal, dailyBaseline),
    [currentMonthGoal, dailyBaseline, data, fixedExpenses, today],
  );

  const upcoming = useMemo(
    () => upcomingPayments(data, today, 30, fixedExpenses).slice(0, 5),
    [data, fixedExpenses, today],
  );

  const moveMonth = (diff: number) => {
    const next = addMonths(month, diff);
    if (!isSupportedDate(monthStart(next))) return;
    setMonth(next);
    setSelected(next === monthKey(today) ? today : monthStart(next));
  };

  const toggleExpand = () => {
    if (expanded) {
      setMonth(monthKey(today));
      if (selected < thisWeek.start || selected > thisWeek.end) setSelected(today);
    }
    setExpanded((prev) => !prev);
  };

  const openExpense = (transaction: Transaction | null) => {
    setEditingTx(transaction);
    setExpenseModalVisible(true);
  };

  const openEvent = (id: string) => router.push({ pathname: "/events/[id]", params: { id } });

  const handleSaveExpense = (draft: ExpenseDraft) => {
    if (editingTx) updateTransaction(editingTx.id, draft);
    else addTransaction(draft);
    setEditingTx(null);
  };

  const summary = monthSummary(forecast, monthKey(today));

  return (
    <>
      <ScrollView
        style={[styles.container, { backgroundColor: colors.page, marginTop: insets.top }]}
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          {expanded ? (
            <View style={styles.monthNav}>
              <Pressable
                onPress={() => moveMonth(-1)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="이전 달"
                style={styles.navButton}
              >
                <Ionicons name="chevron-back" size={20} color={colors["ink-2"]} />
              </Pressable>
              <AppText weight="bold" size={19}>
                {monthTitle(month, today)}
              </AppText>
              <Pressable
                onPress={() => moveMonth(1)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="다음 달"
                style={styles.navButton}
              >
                <Ionicons name="chevron-forward" size={20} color={colors["ink-2"]} />
              </Pressable>
            </View>
          ) : (
            <AppText weight="bold" size={19} style={styles.weekTitle}>
              {weekLabelKo(today)}
            </AppText>
          )}
          <Pressable onPress={toggleExpand} hitSlop={12} accessibilityRole="button">
            <AppText weight="bold" size={15} tone="primary">
              {expanded ? "이번 주만" : "한 달 보기"}
            </AppText>
          </Pressable>
        </View>

        <View style={styles.summary}>
          <AppText weight="medium" size={16} tone="ink-2">
            {summary.lead}
          </AppText>
          <DisplayText size={32} tone={forecast.status === "over" ? "critical" : "ink"}>
            {summary.main}
          </DisplayText>
          <AppText size={15} tone="ink-2" style={styles.summaryDetail}>
            {summary.detail}
          </AppText>
          <Pressable
            onPress={() => router.push("/insights")}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityHint="최근 소비 패턴과 AI 코칭을 확인해요"
            style={({ pressed }) => [styles.insightsLink, pressed && styles.pressed]}
          >
            <Ionicons name="stats-chart" size={14} color={colors.primary} />
            <AppText weight="semibold" size={14} tone="primary">
              소비 분석 보기
            </AppText>
            <Ionicons name="chevron-forward" size={14} color={colors.primary} />
          </Pressable>
        </View>

        <CalendarSection
          data={data}
          today={today}
          month={month}
          selected={selected}
          expanded={expanded}
          weekDays={week.days}
          fixedExpenses={fixedExpenses}
          activeGoal={activeGoal}
          dailyBaseline={dailyBaseline}
          onSelectDate={(date) => {
            setSelected(date);
            setMonth(monthKey(date));
          }}
        />

        <DayPanel
          date={selected}
          onOpenExpense={openExpense}
          onOpenEvent={openEvent}
          onAddEvent={() => router.push({ pathname: "/(tabs)/add", params: { date: selected } })}
        />

        {upcoming.length > 0 && (
          <View style={styles.upcoming}>
            <AppText weight="bold" size={18}>
              앞으로 나갈 돈
            </AppText>
            {upcoming.map((item) => {
              const event = item.kind === "event" ? data.events.find((e) => e.id === item.id) : undefined;
              const object = event
                ? objectForEvent(event.title, event.eventType, event.prediction?.items ?? [])
                : objectForSpend("subscription", item.title);
              return (
                <Pressable
                  key={item.id}
                  disabled={!event}
                  onPress={() => openEvent(item.id)}
                  accessibilityRole={event ? "button" : "text"}
                  style={({ pressed }) => [styles.upcomingRow, pressed && styles.pressed]}
                >
                  <ObjectImage object={object} size={44} />
                  <View style={styles.rowText}>
                    <AppText weight="medium" size={16} numberOfLines={1}>
                      {item.title}
                    </AppText>
                    <AppText size={14} tone="muted">
                      {dayLineKo(item.date, today)}
                    </AppText>
                  </View>
                  <AppText weight="bold" size={16}>
                    {formatWon(item.amount)}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      <ExpenseEditorModal
        visible={expenseModalVisible}
        defaultDate={selected}
        editing={editingTx}
        onClose={() => {
          setExpenseModalVisible(false);
          setEditingTx(null);
        }}
        onSave={handleSaveExpense}
        onDelete={removeTransaction}
      />
    </>
  );
}

/** 올해면 "12월", 다른 해면 "2027년 1월" */
function monthTitle(month: string, today: ISODate): string {
  const { y, m } = parseISODate(monthStart(month));
  return y === parseISODate(today).y ? `${m}월` : `${y}년 ${m}월`;
}

function monthSummary(forecast: MonthForecast, currentMonth: string): { lead: string; main: string; detail: string } {
  const { month, budget, spent, projectedBalance: balance } = forecast;
  const name = `${Number(month.slice(5))}월`;
  const later = forecast.eventsProjected + forecast.routineProjected;
  if (month < currentMonth) {
    return {
      lead: `${name}에는`,
      main: balance >= 0 ? `${formatWon(balance)} 남겼어요` : `${formatWon(-balance)} 더 썼어요`,
      detail: `예산 ${formatWon(budget)} 중에 ${formatWon(spent)} 썼어요`,
    };
  }
  return {
    lead: `이대로 쓰면 ${name} 말에`,
    main: balance >= 0 ? `${formatWon(balance)} 남아요` : `${formatWon(-balance)} 모자라요`,
    detail: `예산 ${formatWon(budget)} 중에 ${formatWon(spent)} 썼어요\n앞으로 ${formatWon(later)} 더 쓸 것 같아요`,
  };
}

/** 고른 날에 쓴 돈과 쓸 돈 */
function DayPanel({
  date,
  onOpenExpense,
  onOpenEvent,
  onAddEvent,
}: {
  date: ISODate;
  onOpenExpense: (transaction: Transaction | null) => void;
  onOpenEvent: (id: string) => void;
  onAddEvent: () => void;
}) {
  const { data, today, fixedExpenses, savedGoals, dailyBaseline } = useAppData();
  const { colors } = useAppTheme();
  const goal = savedGoals[monthKey(date)];

  const items = useMemo(() => dayBoxItems(data, date, today, fixedExpenses), [data, date, fixedExpenses, today]);
  const [day] = useMemo(
    () => dailySpend(data, date, date, today, fixedExpenses, goal, dailyBaseline),
    [dailyBaseline, data, date, fixedExpenses, goal, today],
  );

  // 물건으로 나온 일정 말고도 이날에 걸친 일정 (지난 일정, 여러 날 이어지는 일정)
  const shownEvents = new Set(items.map((i) => i.eventId));
  const otherEvents = data.events.filter((e) => e.startDate <= date && e.endDate >= date && !shownEvents.has(e.id));

  const planned = items.filter((i) => i.kind !== "spent").reduce((sum, i) => sum + i.amount, 0);
  const text = dayText(date, today, day.actualAmount, planned, day.amount);

  const row: ObjectRowItem[] = items.map((item) => {
    const transaction = data.transactions.find((t) => t.id === item.transactionId);
    return {
      key: item.id,
      object: item.object,
      label: item.title,
      amount: item.amount,
      expected: item.kind !== "spent",
      hint: transaction ? "눌러서 고쳐요" : item.eventId ? "눌러서 일정을 봐요" : undefined,
      onPress: transaction
        ? () => onOpenExpense(transaction)
        : item.eventId
          ? () => onOpenEvent(item.eventId!)
          : undefined,
    };
  });

  return (
    <View style={[styles.panel, { backgroundColor: colors["surface-2"] }]}>
      <View style={styles.panelText}>
        <AppText weight="medium" size={16} tone="ink-2">
          {dayLineKo(date, today)}
        </AppText>
        <DisplayText size={30}>{text.main}</DisplayText>
        {text.detail !== "" && (
          <AppText size={15} tone="ink-2">
            {text.detail}
          </AppText>
        )}
      </View>

      {row.length > 0 && <ObjectRow items={row} />}

      {otherEvents.map((event) => {
        const cost = eventCost(data, event);
        return (
          <Pressable
            key={event.id}
            onPress={() => onOpenEvent(event.id)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.eventRow, pressed && styles.pressed]}
          >
            <ObjectImage object={objectForEvent(event.title, event.eventType, event.prediction?.items ?? [])} size={36} />
            <AppText weight="medium" size={16} numberOfLines={1} style={styles.rowText}>
              {event.title}
            </AppText>
            {cost.amount > 0 && (
              <AppText weight="bold" size={16}>
                {cost.kind === "predicted" ? "예상 " : ""}
                {formatWon(cost.amount)}
              </AppText>
            )}
            <Ionicons name="chevron-forward" size={16} color={colors["ink-2"]} />
          </Pressable>
        );
      })}

      <View style={styles.actions}>
        {date <= today && <WideButton label="쓴 돈 적기" onPress={() => onOpenExpense(null)} style={styles.action} />}
        <WideButton
          label="일정 넣기"
          kind={date <= today ? "sub" : "main"}
          onPress={onAddEvent}
          style={[styles.action, date <= today && { backgroundColor: colors.surface }]}
        />
      </View>
    </View>
  );
}

function dayText(
  date: ISODate,
  today: ISODate,
  spent: number,
  planned: number,
  total: number,
): { main: string; detail: string } {
  if (date > today) {
    const routine = total - planned;
    return {
      main: total > 0 ? `${formatWon(total)} 쓸 것 같아요` : "정해진 지출이 없어요",
      detail:
        total === 0
          ? ""
          : planned > 0
            ? `정해진 돈 ${formatWon(planned)}에 평소 생활비 ${formatWon(routine)}을 더했어요`
            : "평소 하루에 쓰는 만큼이에요",
    };
  }
  return {
    main: spent > 0 ? `${formatWon(spent)} 썼어요` : "쓴 돈이 없어요",
    detail: planned > 0 ? `오늘 ${formatWon(planned)} 더 쓸 것 같아요` : "",
  };
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingTop: 8 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 14,
    paddingRight: 22,
    minHeight: 40,
  },
  monthNav: { flexDirection: "row", alignItems: "center", gap: 4 },
  navButton: { padding: 4 },
  weekTitle: { paddingLeft: 8 },
  summary: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 18, gap: 2 },
  summaryDetail: { lineHeight: 22, marginTop: 2 },
  insightsLink: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 8,
    paddingVertical: 4,
  },
  panel: { marginTop: 14, paddingTop: 20, paddingBottom: 22, gap: 16 },
  panelText: { paddingHorizontal: 22, gap: 2 },
  actions: { flexDirection: "row", gap: 10, paddingHorizontal: 22 },
  action: { flex: 1 },
  eventRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 22 },
  rowText: { flex: 1, gap: 2 },
  upcoming: { paddingHorizontal: 22, paddingTop: 26, paddingBottom: 34, gap: 16 },
  upcomingRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  pressed: { opacity: 0.7 },
});

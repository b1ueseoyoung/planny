import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import {
  addMonths,
  dDayLabel,
  formatDateKo,
  formatMonthKo,
  isSupportedDate,
  monthKey,
  monthStart,
} from "@planny/core/date";
import { computeMonthForecast, eventCost } from "@planny/core/forecast";
import { formatSignedWon, formatWon } from "@planny/core/format";
import { upcomingPayments, weekLabelKo, weekRange, weekSummary } from "@planny/core/home-summary";
import type { ISODate, Transaction } from "@planny/core/types";
import { useAppData } from "@planny/store";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { BudgetStatusBadge } from "@/components/BudgetStatusBadge";
import { CalendarSection } from "@/components/CalendarSection";
import { ExpenseEditorModal, type ExpenseDraft } from "@/components/ExpenseEditorModal";
import { useAppTheme } from "@/theme/ThemeProvider";

export default function CalendarScreen() {
  const {
    data,
    today,
    fixedExpenses,
    savedGoals,
    monthlyBudgets,
    auth,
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
    () => computeMonthForecast(data, month, today, { fixedExpenses, adjustments: activeGoal, monthlyBudgets }),
    [activeGoal, data, fixedExpenses, month, monthlyBudgets, today],
  );

  const week = useMemo(
    () => weekSummary(data, today, fixedExpenses, currentMonthGoal),
    [currentMonthGoal, data, fixedExpenses, today],
  );

  const upcoming = useMemo(
    () => upcomingPayments(data, today, 30, fixedExpenses).slice(0, 5),
    [data, fixedExpenses, today],
  );

  const dayEvents = useMemo(
    () => data.events.filter((e) => e.startDate <= selected && e.endDate >= selected),
    [data.events, selected],
  );

  const dayTransactions = useMemo(
    () => data.transactions.filter((t) => t.date === selected),
    [data.transactions, selected],
  );

  const daySpentTotal = dayTransactions.reduce((sum, t) => sum + t.amount, 0);

  const moveMonth = (diff: number) => {
    const next = addMonths(month, diff);
    if (!isSupportedDate(monthStart(next))) return;
    setMonth(next);
    setSelected(next === monthKey(today) ? today : monthStart(next));
  };

  const toggleExpand = () => {
    if (expanded) {
      setMonth(monthKey(today));
      if (selected < thisWeek.start || selected > thisWeek.end) {
        setSelected(today);
      }
    }
    setExpanded((prev) => !prev);
  };

  const handleSaveExpense = (draft: ExpenseDraft) => {
    if (editingTx) {
      updateTransaction(editingTx.id, draft);
    } else {
      addTransaction(draft);
    }
    setEditingTx(null);
  };

  const balanceTone =
    forecast.status === "over" ? "critical" : forecast.status === "tight" ? "warning" : "good";
  const spentRatio = forecast.budget > 0 ? Math.min(1, forecast.spent / forecast.budget) : 0;
  const projectedExtraRatio =
    forecast.budget > 0
      ? Math.min(1 - spentRatio, (forecast.eventsProjected + forecast.routineProjected) / forecast.budget)
      : 0;

  return (
    <>
      <ScrollView
        style={[styles.container, { backgroundColor: colors.page }]}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}
      >
        {/* 상단 헤더 */}
        <View style={styles.header}>
          <View>
            <AppText weight="semibold" size={13} tone="muted">
              <AppText weight="bold" size={13} tone="primary">
                Planny
              </AppText>
              {data.userName !== "나" ? ` · ${data.userName}님` : ""}
              {auth.authenticated ? " · 동기화" : ""}
            </AppText>
            <AppText weight="bold" size={23}>
              {expanded ? formatMonthKo(month) : weekLabelKo(today)}
            </AppText>
          </View>
          <BudgetStatusBadge status={forecast.status} />
        </View>

        {/* 한 달 예상 잔액 카드 */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.balanceHeader}>
            <AppText weight="medium" size={13} tone="muted">
              {formatMonthKo(month)} 예상 잔액
            </AppText>
            <AppText size={12} tone="muted">
              예산 {formatWon(forecast.budget)}
            </AppText>
          </View>

          <AppText weight="bold" size={28} tone={balanceTone} style={styles.balanceAmount}>
            {formatSignedWon(forecast.projectedBalance)}
          </AppText>

          <View style={[styles.progressTrack, { backgroundColor: colors["surface-2"] }]}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.round(spentRatio * 100)}%`, backgroundColor: colors.primary },
              ]}
            />
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.round(projectedExtraRatio * 100)}%`,
                  backgroundColor: colors["series-2"],
                },
              ]}
            />
          </View>

          <View style={styles.breakdownRow}>
            <View style={[styles.statBox, { backgroundColor: colors["surface-2"] }]}>
              <View style={styles.statLabelRow}>
                <View style={[styles.dot, { backgroundColor: colors.primary }]} />
                <AppText size={11} tone="muted">
                  쓴 돈
                </AppText>
              </View>
              <AppText weight="semibold" size={13}>
                {formatWon(forecast.spent)}
              </AppText>
            </View>
            <View style={[styles.statBox, { backgroundColor: colors["surface-2"] }]}>
              <View style={styles.statLabelRow}>
                <View style={[styles.dot, { backgroundColor: colors["series-2"] }]} />
                <AppText size={11} tone="muted">
                  예정 일정
                </AppText>
              </View>
              <AppText weight="semibold" size={13}>
                {formatWon(forecast.eventsProjected)}
              </AppText>
            </View>
            <View style={[styles.statBox, { backgroundColor: colors["surface-2"] }]}>
              <View style={styles.statLabelRow}>
                <View style={[styles.dot, { backgroundColor: colors["series-3"] }]} />
                <AppText size={11} tone="muted">
                  남은 생활비
                </AppText>
              </View>
              <AppText weight="semibold" size={13}>
                {formatWon(forecast.routineProjected)}
              </AppText>
            </View>
          </View>
        </View>

        {/* 주간 스트립 ↔ 월 달력 */}
        <CalendarSection
          data={data}
          today={today}
          month={month}
          selected={selected}
          expanded={expanded}
          weekDays={week.days}
          fixedExpenses={fixedExpenses}
          activeGoal={activeGoal}
          onSelectDate={(date) => {
            setSelected(date);
            setMonth(monthKey(date));
          }}
          onToggleExpand={toggleExpand}
          onMoveMonth={moveMonth}
        />

        {/* 선택한 날짜의 일정 및 지출 기록 */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.dayHeader}>
            <View>
              <AppText weight="bold" size={16}>
                {formatDateKo(selected)}
              </AppText>
              <AppText size={12} tone="muted">
                기록된 지출 {formatWon(daySpentTotal)}
              </AppText>
            </View>
            <View style={styles.dayActionRow}>
              <Pressable
                onPress={() => {
                  setEditingTx(null);
                  setExpenseModalVisible(true);
                }}
                style={[styles.smallPrimaryBtn, { backgroundColor: colors["primary-fill"] }]}
              >
                <Ionicons name="add" size={15} color={colors["on-primary"]} />
                <AppText weight="semibold" size={12} tone="on-primary">
                  지출
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => router.push({ pathname: "/(tabs)/add", params: { date: selected } })}
                style={[styles.smallSecondaryBtn, { backgroundColor: colors["surface-2"] }]}
              >
                <AppText weight="semibold" size={12} tone="ink-2">
                  + 일정
                </AppText>
              </Pressable>
            </View>
          </View>

          {dayEvents.length > 0 && (
            <View style={styles.sectionList}>
              <AppText weight="medium" size={12} tone="muted">
                일정
              </AppText>
              {dayEvents.map((ev) => {
                const cost = eventCost(data, ev);
                return (
                  <Link key={ev.id} href={{ pathname: "/events/[id]", params: { id: ev.id } }} asChild>
                    <Pressable
                      style={StyleSheet.flatten([
                        styles.rowItem,
                        { backgroundColor: colors["surface-2"], borderColor: colors.line },
                      ])}
                    >
                      <View style={styles.rowLeft}>
                        <AppText weight="semibold" size={14} numberOfLines={1}>
                          {ev.title}
                        </AppText>
                        <AppText size={12} tone="muted">
                          {EVENT_TYPE_LABEL[ev.eventType]}
                          {ev.location ? ` · ${ev.location}` : ""}
                        </AppText>
                      </View>
                      <View style={styles.rowRight}>
                        {cost.amount > 0 && (
                          <AppText
                            weight="semibold"
                            size={14}
                            tone={cost.kind === "actual" ? "ink" : "primary"}
                          >
                            {cost.kind === "predicted" ? "예상 " : ""}
                            {formatWon(cost.amount)}
                          </AppText>
                        )}
                        <Ionicons name="chevron-forward" size={15} color={colors.muted} />
                      </View>
                    </Pressable>
                  </Link>
                );
              })}
            </View>
          )}

          <View style={styles.sectionList}>
            <AppText weight="medium" size={12} tone="muted">
              지출 내역
            </AppText>
            {dayTransactions.length === 0 ? (
              <AppText size={13} tone="muted" style={styles.emptyText}>
                이 날 기록된 지출이 없어요. 위 &ldquo;+ 지출&rdquo; 버튼으로 바로 남길 수 있어요.
              </AppText>
            ) : (
              dayTransactions.map((tx) => (
                <Pressable
                  key={tx.id}
                  onPress={() => {
                    setEditingTx(tx);
                    setExpenseModalVisible(true);
                  }}
                  style={[styles.rowItem, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
                >
                  <View style={styles.rowLeft}>
                    <AppText weight="medium" size={14} numberOfLines={1}>
                      {tx.merchant}
                    </AppText>
                    <AppText size={12} tone="muted">
                      {CATEGORY_LABEL[tx.category]}
                    </AppText>
                  </View>
                  <AppText weight="semibold" size={14}>
                    {formatWon(tx.amount)}
                  </AppText>
                </Pressable>
              ))
            )}
          </View>
        </View>

        {/* 다가오는 지출 */}
        {upcoming.length > 0 && (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <AppText weight="semibold" size={15}>
              다가오는 예정 지출 (30일)
            </AppText>
            <View style={styles.sectionList}>
              {upcoming.map((item) => {
                const content = (
                  <View
                    style={[styles.rowItem, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
                  >
                    <View style={styles.rowLeft}>
                      <AppText weight="medium" size={14} numberOfLines={1}>
                        {item.title}
                      </AppText>
                      <AppText size={12} tone="muted">
                        {formatDateKo(item.date)} · {dDayLabel(item.date, today)}
                      </AppText>
                    </View>
                    <AppText weight="semibold" size={14} tone="primary">
                      {formatWon(item.amount)}
                    </AppText>
                  </View>
                );

                return item.kind === "event" ? (
                  <Link key={item.id} href={{ pathname: "/events/[id]", params: { id: item.id } }} asChild>
                    <Pressable>{content}</Pressable>
                  </Link>
                ) : (
                  <View key={item.id}>{content}</View>
                );
              })}
            </View>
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 36,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  balanceHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  balanceAmount: {
    letterSpacing: -0.6,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    flexDirection: "row",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
  },
  breakdownRow: {
    flexDirection: "row",
    gap: 8,
  },
  statBox: {
    flex: 1,
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  statLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  dayHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  dayActionRow: {
    flexDirection: "row",
    gap: 6,
  },
  smallPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  smallSecondaryBtn: {
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  sectionList: {
    gap: 8,
  },
  rowItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 10,
  },
  rowLeft: {
    flex: 1,
    gap: 2,
  },
  rowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  emptyText: {
    paddingVertical: 6,
  },
});

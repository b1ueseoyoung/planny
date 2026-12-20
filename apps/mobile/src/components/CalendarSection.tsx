// 홈 화면의 주간 스트립 ↔ 월 달력 전환 컴포넌트.
// 날짜별 지출 금액은 @planny/core/forecast의 dailySpend 결과를 그대로 보여준다.

import { Ionicons } from "@expo/vector-icons";
import {
  WEEKDAYS_KO,
  dayOfWeek,
  formatMonthKo,
  monthEnd,
  monthStart,
  parseISODate,
} from "@planny/core/date";
import { dailySpend, type DaySpend } from "@planny/core/forecast";
import { formatCompact } from "@planny/core/format";
import type { Adjustments, AppData, FixedExpense, ISODate, MonthKey } from "@planny/core/types";
import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";

export interface CalendarSectionProps {
  data: AppData;
  today: ISODate;
  month: MonthKey;
  selected: ISODate;
  expanded: boolean;
  weekDays: DaySpend[];
  fixedExpenses: FixedExpense[];
  activeGoal?: Adjustments;
  onSelectDate: (date: ISODate) => void;
  onToggleExpand: () => void;
  onMoveMonth: (diff: number) => void;
}

export function CalendarSection({
  data,
  today,
  month,
  selected,
  expanded,
  weekDays,
  fixedExpenses,
  activeGoal,
  onSelectDate,
  onToggleExpand,
  onMoveMonth,
}: CalendarSectionProps) {
  const { colors } = useAppTheme();

  const eventDateSet = useMemo(() => {
    const set = new Set<string>();
    const from = expanded ? monthStart(month) : (weekDays[0]?.date ?? today);
    const to = expanded ? monthEnd(month) : (weekDays[weekDays.length - 1]?.date ?? today);
    for (const ev of data.events) {
      if (ev.endDate < from || ev.startDate > to) continue;
      // 표시 범위 안에서 일정이 걸치는 날짜에 점을 표시한다
      for (const day of expanded ? getMonthDates(month) : weekDays.map((d) => d.date)) {
        if (day >= ev.startDate && day <= ev.endDate) set.add(day);
      }
    }
    return set;
  }, [data.events, expanded, month, today, weekDays]);

  const monthDays = useMemo(() => {
    if (!expanded) return [];
    return dailySpend(data, monthStart(month), monthEnd(month), today, fixedExpenses, activeGoal);
  }, [activeGoal, data, expanded, fixedExpenses, month, today]);

  const leadingBlanks = expanded ? dayOfWeek(monthStart(month)) : 0;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
      <View style={styles.topRow}>
        <View style={styles.monthNav}>
          {expanded ? (
            <>
              <Pressable onPress={() => onMoveMonth(-1)} hitSlop={8} style={styles.navIcon}>
                <Ionicons name="chevron-back" size={18} color={colors["ink-2"]} />
              </Pressable>
              <AppText weight="semibold" size={15}>
                {formatMonthKo(month)}
              </AppText>
              <Pressable onPress={() => onMoveMonth(1)} hitSlop={8} style={styles.navIcon}>
                <Ionicons name="chevron-forward" size={18} color={colors["ink-2"]} />
              </Pressable>
            </>
          ) : (
            <AppText weight="semibold" size={15}>
              이번 주 소비 흐름
            </AppText>
          )}
        </View>
        <Pressable
          onPress={onToggleExpand}
          style={[styles.toggleButton, { backgroundColor: colors["surface-2"] }]}
        >
          <AppText weight="medium" size={12} tone="ink-2">
            {expanded ? "주간 보기" : "월 달력"}
          </AppText>
        </Pressable>
      </View>

      <View style={styles.weekdayRow}>
        {WEEKDAYS_KO.map((label, idx) => (
          <View key={label} style={styles.weekdayCell}>
            <AppText
              weight="medium"
              size={11}
              tone={idx === 0 ? "critical" : idx === 6 ? "primary" : "muted"}
            >
              {label}
            </AppText>
          </View>
        ))}
      </View>

      {!expanded ? (
        <View style={styles.grid}>
          {weekDays.map((day) => (
            <DayCell
              key={day.date}
              day={day}
              isToday={day.date === today}
              isSelected={day.date === selected}
              hasEvent={eventDateSet.has(day.date)}
              onPress={() => onSelectDate(day.date)}
            />
          ))}
        </View>
      ) : (
        <View style={styles.grid}>
          {Array.from({ length: leadingBlanks }).map((_, i) => (
            <View key={`blank-${i}`} style={styles.cellWrapper} />
          ))}
          {monthDays.map((day) => (
            <DayCell
              key={day.date}
              day={day}
              isToday={day.date === today}
              isSelected={day.date === selected}
              hasEvent={eventDateSet.has(day.date)}
              onPress={() => onSelectDate(day.date)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function getMonthDates(month: MonthKey): ISODate[] {
  const start = parseISODate(monthStart(month));
  const end = parseISODate(monthEnd(month));
  const dates: ISODate[] = [];
  for (let d = start.d; d <= end.d; d++) {
    dates.push(`${month}-${String(d).padStart(2, "0")}`);
  }
  return dates;
}

function DayCell({
  day,
  isToday,
  isSelected,
  hasEvent,
  onPress,
}: {
  day: DaySpend;
  isToday: boolean;
  isSelected: boolean;
  hasEvent: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { d } = parseISODate(day.date);

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.cellWrapper,
        styles.dayCell,
        isSelected && { backgroundColor: colors["primary-soft"], borderColor: colors.primary },
        !isSelected && isToday && { backgroundColor: colors["surface-2"], borderColor: colors.line },
      ]}
    >
      <AppText
        weight={isSelected || isToday ? "bold" : "medium"}
        size={13}
        tone={isSelected ? "primary" : isToday ? "ink" : "ink-2"}
      >
        {d}
      </AppText>
      <AppText
        size={10}
        tone={day.kind === "actual" ? "ink" : "muted"}
        numberOfLines={1}
      >
        {day.amount > 0 ? formatCompact(day.amount) : "-"}
      </AppText>
      <View
        style={[
          styles.eventDot,
          { backgroundColor: hasEvent ? colors["series-2"] : "transparent" },
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  navIcon: {
    padding: 4,
  },
  toggleButton: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  weekdayRow: {
    flexDirection: "row",
  },
  weekdayCell: {
    width: "14.285%",
    alignItems: "center",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cellWrapper: {
    width: "14.285%",
    paddingVertical: 6,
    alignItems: "center",
  },
  dayCell: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "transparent",
    gap: 2,
  },
  eventDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    marginTop: 1,
  },
});

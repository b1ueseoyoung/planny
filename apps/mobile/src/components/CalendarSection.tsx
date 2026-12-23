// 달력 화면의 월 달력과 이번 주 보기.
// 날짜별 지출 금액은 @planny/core/forecast의 dailySpend 결과를 그대로 보여준다.

import {
  WEEKDAYS_KO,
  dayOfWeek,
  monthEnd,
  monthStart,
  parseISODate,
} from "@planny/core/date";
import { dailySpend, type DaySpend } from "@planny/core/forecast";
import { formatCompact, formatWon } from "@planny/core/format";
import { objectForEvent, type BoxObject } from "@planny/core/month-box";
import type { DailyBaseline } from "@planny/core/daily-baseline";
import type { Adjustments, AppData, FixedExpense, ISODate, MonthKey } from "@planny/core/types";
import { useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ObjectImage } from "@/box/ObjectImage";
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
  dailyBaseline?: DailyBaseline;
  onSelectDate: (date: ISODate) => void;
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
  dailyBaseline,
  onSelectDate,
}: CalendarSectionProps) {
  // 일정이 있는 날에는 그 일정의 물건을 작게 놓는다 (하루에 여러 개면 가장 먼저 시작한 일정)
  const eventObjects = useMemo(() => {
    const objects = new Map<ISODate, BoxObject>();
    const from = expanded ? monthStart(month) : (weekDays[0]?.date ?? today);
    const to = expanded ? monthEnd(month) : (weekDays[weekDays.length - 1]?.date ?? today);
    const events = [...data.events].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
    for (const ev of events) {
      if (ev.endDate < from || ev.startDate > to) continue;
      const object = objectForEvent(ev.title, ev.eventType, ev.prediction?.items ?? []);
      for (const day of expanded ? getMonthDates(month) : weekDays.map((d) => d.date)) {
        if (day >= ev.startDate && day <= ev.endDate && !objects.has(day)) objects.set(day, object);
      }
    }
    return objects;
  }, [data.events, expanded, month, today, weekDays]);

  const monthDays = useMemo(() => {
    if (!expanded) return [];
    return dailySpend(data, monthStart(month), monthEnd(month), today, fixedExpenses, activeGoal, dailyBaseline);
  }, [activeGoal, dailyBaseline, data, expanded, fixedExpenses, month, today]);

  const leadingBlanks = expanded ? dayOfWeek(monthStart(month)) : 0;

  return (
    <View style={styles.wrap}>
      <View style={styles.weekdayRow}>
        {WEEKDAYS_KO.map((label, idx) => (
          <View key={label} style={styles.weekdayCell}>
            <AppText
              weight="medium"
              size={13}
              tone={idx === 0 ? "critical" : "muted"}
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
              object={eventObjects.get(day.date)}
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
              object={eventObjects.get(day.date)}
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
  object,
  onPress,
}: {
  day: DaySpend;
  isToday: boolean;
  isSelected: boolean;
  object?: BoxObject;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const { m, d } = parseISODate(day.date);
  const spent = day.kind === "actual";

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`${m}월 ${d}일${isToday ? ", 오늘" : ""}${object ? ", 일정 있음" : ""}, ${spent ? "" : "예상 "}${formatWon(day.amount)}`}
      style={[styles.cellWrapper, styles.dayCell, isSelected && { backgroundColor: colors["primary-fill"] }]}
    >
      <AppText
        weight={isSelected || isToday ? "bold" : "medium"}
        size={16}
        tone={isSelected ? "on-primary" : isToday ? "primary" : "ink"}
      >
        {d}
      </AppText>
      <AppText
        size={12}
        tone={isSelected ? "on-primary" : spent ? "ink-2" : "muted"}
        numberOfLines={1}
        maxFontSizeMultiplier={1.15}
      >
        {day.amount > 0 ? formatCompact(day.amount) : " "}
      </AppText>
      <View style={styles.object}>{object && <ObjectImage object={object} size={22} />}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 4, paddingHorizontal: 12 },
  weekdayRow: { flexDirection: "row" },
  weekdayCell: { width: "14.285%", alignItems: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  cellWrapper: { width: "14.285%", paddingVertical: 5, alignItems: "center" },
  dayCell: { borderRadius: 10 },
  object: { height: 22, justifyContent: "center" },
});

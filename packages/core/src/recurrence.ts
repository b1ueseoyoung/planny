// 반복 일정 생성 유틸리티 (매주 · 격주 · 매달)
import type { EventPrediction, ISODate } from "./types";
import { addDays, addMonths, daysInMonth, diffDays, monthKey, parseISODate, toISODate } from "./date";

export type RecurrenceFrequency = "none" | "weekly" | "biweekly" | "monthly";

export const RECURRENCE_LABEL: Record<RecurrenceFrequency, string> = {
  none: "반복 안 함",
  weekly: "매주",
  biweekly: "격주",
  monthly: "매달",
};

export const MAX_RECURRENCE_COUNT = 12;

function addMonthsClamped(baseDate: ISODate, monthsOffset: number): ISODate {
  const { d } = parseISODate(baseDate);
  const targetMonth = addMonths(monthKey(baseDate), monthsOffset);
  const [y, m] = targetMonth.split("-").map(Number);
  const clampedDay = Math.min(d, daysInMonth(targetMonth));
  return toISODate(y, m, clampedDay);
}

/**
 * 하나의 예측 일정을 반복 규칙(frequency, count)에 따라 여러 개의 일정 예측으로 전개한다.
 * 여러 날 일정은 기간(박/일수)을 유지하며, 매달 반복 시 말일(31일→28일→31일)을 안전하게 보정한다.
 */
export function expandRecurringPrediction(
  base: EventPrediction,
  frequency: RecurrenceFrequency,
  rawCount: number,
): EventPrediction[] {
  const count = Math.min(MAX_RECURRENCE_COUNT, Math.max(1, Math.round(rawCount)));
  if (frequency === "none" || count <= 1) return [base];

  const durationDays = Math.max(0, diffDays(base.endDate, base.startDate));
  const results: EventPrediction[] = [];

  for (let i = 0; i < count; i++) {
    let startDate: ISODate;
    if (i === 0) {
      startDate = base.startDate;
    } else if (frequency === "weekly") {
      startDate = addDays(base.startDate, i * 7);
    } else if (frequency === "biweekly") {
      startDate = addDays(base.startDate, i * 14);
    } else {
      startDate = addMonthsClamped(base.startDate, i);
    }
    const endDate = addDays(startDate, durationDays);
    results.push({
      ...base,
      startDate,
      endDate,
      items: base.items.map((item) => ({ ...item })),
      reasons: [...base.reasons],
      savingTips: base.savingTips.map((tip) => ({ ...tip })),
      ...(base.people ? { people: [...base.people] } : {}),
    });
  }

  return results;
}

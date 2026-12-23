// 홈 화면 요약 카드용 계산 (이번 주, 소비 날씨, 연속 기록, 다가오는 지출, 카테고리별 전망).
// 날짜별 금액은 forecast.ts의 dailySpend 기준을 그대로 따른다.
import type {
  Adjustments,
  AppData,
  CalendarEvent,
  Category,
  EventType,
  FixedExpense,
  ISODate,
  MonthForecast,
  MonthlyBudgets,
  Transaction,
} from "./types";
import { addDays, dayOfWeek, daysInMonth, monthKey, monthStart, parseISODate, toISODate } from "./date";
import type { DailyBaseline } from "./daily-baseline";
import {
  budgetForMonth,
  dailySpend,
  fixedExpensesInRange,
  isUpcoming,
  predictionTotal,
  routineDailyTotal,
  type DaySpend,
} from "./forecast";

/** 일요일에 시작하는 이번 주 */
export function weekRange(today: ISODate): { start: ISODate; end: ISODate } {
  const start = addDays(today, -dayOfWeek(today));
  return { start, end: addDays(start, 6) };
}

const WEEK_ORDINAL = ["첫째", "둘째", "셋째", "넷째", "다섯째", "여섯째"];

/** "11월 넷째 주" (두 달에 걸친 주도 일관되게 보이도록 그 주의 목요일 기준으로 계산한다) */
export function weekLabelKo(today: ISODate): string {
  const anchor = addDays(weekRange(today).start, 4);
  const { m, d } = parseISODate(anchor);
  const index = Math.floor((d - 1 + dayOfWeek(monthStart(monthKey(anchor)))) / 7);
  return `${m}월 ${WEEK_ORDINAL[index]} 주`;
}

/** 하루 예산: 그 달의 예산을 일수로 나눈 값 */
export function dailyBudgetOf(data: AppData, date: ISODate, monthlyBudgets?: MonthlyBudgets): number {
  const m = monthKey(date);
  return budgetForMonth(data, m, monthlyBudgets) / daysInMonth(m);
}

export interface WeekSummary {
  days: DaySpend[];
  /** 이번 주 합계 (지난 날은 실제, 남은 날은 예상) */
  total: number;
  /** 일정 없는 평소 한 주 생활비 */
  usual: number;
}

export function weekSummary(
  data: AppData,
  today: ISODate,
  fixedExpenses: FixedExpense[] = [],
  adjustments: Adjustments = {},
  dailyBaseline?: DailyBaseline,
): WeekSummary {
  const { start, end } = weekRange(today);
  const days = dailySpend(data, start, end, today, fixedExpenses, adjustments, dailyBaseline);
  return {
    days,
    total: days.reduce((sum, d) => sum + d.amount, 0),
    usual: Math.round(routineDailyTotal(data, today, fixedExpenses, dailyBaseline) * 7),
  };
}

/** 평소 한 주와 비교한 이번 주 소비를 날씨로 표현 */
export type SpendWeather = "clear" | "partly" | "cloudy" | "rain";

export const WEATHER_LABEL: Record<SpendWeather, string> = {
  clear: "맑음",
  partly: "구름 조금",
  cloudy: "흐림",
  rain: "비",
};

export function spendWeather(total: number, usual: number): SpendWeather {
  if (usual <= 0 || total <= usual) return "clear";
  const ratio = total / usual;
  if (ratio <= 1.2) return "partly";
  if (ratio <= 1.5) return "cloudy";
  return "rain";
}

export interface BudgetStreak {
  /** 어제부터 거꾸로 하루 예산을 지킨 날 수 */
  streak: number;
  /** 이번 달 지난 날 중 지킨 날 */
  kept: number;
  /** 이번 달 기록이 있는 지난 날 수 (오늘 제외) */
  passed: number;
  /** 최근 7일 지켰는지 (오래된 날부터, 기록 없는 날은 false) */
  recent: boolean[];
}

/** 하루 예산 안에서 쓴 날. 오늘은 아직 안 끝나서 어제까지만, 그리고 기록이 시작된 날 이후만 센다 */
export function budgetStreak(data: AppData, today: ISODate, monthlyBudgets?: MonthlyBudgets): BudgetStreak {
  const dailyBudget = dailyBudgetOf(data, today, monthlyBudgets);
  const kept = (d: DaySpend) => d.hasRecord && d.amount <= dailyBudget;
  const history = dailySpend(data, addDays(today, -60), addDays(today, -1), today);

  let streak = 0;
  for (let i = history.length - 1; i >= 0 && kept(history[i]); i--) streak++;
  const thisMonth = history.filter((d) => d.date >= monthStart(monthKey(today)) && d.hasRecord);
  return {
    streak,
    kept: thisMonth.filter(kept).length,
    passed: thisMonth.length,
    recent: history.slice(-7).map(kept),
  };
}

/** 금액을 빗대는 커피 한 잔 값 */
export const COFFEE_PRICE = 4_500;
/** 금액을 빗대는 치킨 한 마리 값 (배달비 포함) */
export const CHICKEN_PRICE = 29_000;

/** 금액을 체감되는 것으로: 치킨 한 마리 값보다 적으면 커피, 그 이상은 치킨 */
export function tangibleLabel(amount: number): string {
  if (amount < CHICKEN_PRICE) return `커피 ${Math.max(1, Math.round(amount / COFFEE_PRICE))}잔`;
  return `치킨 ${Math.max(1, Math.round(amount / CHICKEN_PRICE))}마리`;
}

/** 앞으로 withinDays일 안의 일정 중 예상 비용이 가장 큰 것 */
export function biggestUpcomingEvent(data: AppData, today: ISODate, withinDays = 14): CalendarEvent | null {
  const until = addDays(today, withinDays);
  let best: CalendarEvent | null = null;
  let bestTotal = 0;
  for (const e of data.events) {
    if (!e.prediction || e.startDate > until || !isUpcoming(data, e, today)) continue;
    const total = predictionTotal(e.prediction);
    if (total > bestTotal) {
      best = e;
      bestTotal = total;
    }
  }
  return best;
}

export interface UpcomingPayment {
  id: string;
  date: ISODate;
  title: string;
  amount: number;
  kind: "event" | "subscription";
  eventType?: EventType;
}

/**
 * 다가오는 일정(예상 비용)과 고정 지출·정기결제를 날짜순으로.
 * 월말(29~31일) 결제는 다음 달 말일로 맞춰 밀리지 않게 계산한다.
 */
export function upcomingPayments(
  data: AppData,
  today: ISODate,
  withinDays = 30,
  fixedExpenses: FixedExpense[] = [],
): UpcomingPayment[] {
  const until = addDays(today, withinDays);
  const events: UpcomingPayment[] = data.events
    .filter((e) => e.prediction && e.startDate <= until && isUpcoming(data, e, today))
    .map((e) => ({
      id: e.id,
      date: e.startDate,
      title: e.title,
      amount: predictionTotal(e.prediction!),
      kind: "event",
      eventType: e.eventType,
    }));

  const registeredKeys = new Set<string>();
  const fixedItems: UpcomingPayment[] = fixedExpensesInRange(fixedExpenses, addDays(today, 1), until).map(
    ({ date, expense }) => {
      registeredKeys.add(expense.title.trim().toLowerCase().replace(/\s+/g, ""));
      return {
        id: `fix_${expense.id}_${date}`,
        date,
        title: expense.title,
        amount: expense.amount,
        kind: "subscription",
      };
    },
  );

  const latest = new Map<string, Transaction>();
  for (const t of data.transactions) {
    if (t.category !== "subscription") continue;
    const key = t.merchant.trim().toLowerCase().replace(/\s+/g, "");
    if (registeredKeys.has(key)) continue;
    const prev = latest.get(t.merchant);
    if (!prev || prev.date < t.date) latest.set(t.merchant, t);
  }
  const subscriptions: UpcomingPayment[] = [];
  for (const t of latest.values()) {
    const next = nextRecurringDateAfter(t.date, today);
    if (next <= until) {
      subscriptions.push({ id: `sub_${t.merchant}`, date: next, title: t.merchant, amount: t.amount, kind: "subscription" });
    }
  }

  return [...events, ...fixedItems, ...subscriptions].sort((a, b) => a.date.localeCompare(b.date));
}

/** 원래 결제일(baseDate)의 '일'을 유지하면서 afterDate보다 뒤인 가장 가까운 다음 결제일을 계산한다 */
export function nextRecurringDateAfter(baseDate: ISODate, afterDate: ISODate): ISODate {
  const { y, m, d } = parseISODate(baseDate);
  let offset = 1;
  while (true) {
    const targetMonth = toISODate(y, m + offset, 1).slice(0, 7);
    const clampedDay = Math.min(d, daysInMonth(targetMonth));
    const candidate = `${targetMonth}-${String(clampedDay).padStart(2, "0")}`;
    if (candidate > afterDate) return candidate;
    offset++;
  }
}

export interface CategoryOutlook {
  category: Category;
  /** 그 달 오늘까지 쓴 돈 */
  spent: number;
  /** 남은 기간 예상 (평소 생활비 + 다가오는 일정 항목) */
  projected: number;
}

/** 그 달 카테고리별 쓴 돈과 남은 기간 예상. 합계가 큰 순서 */
export function categoryOutlook(data: AppData, forecast: MonthForecast, today: ISODate): CategoryOutlook[] {
  const { month } = forecast;
  const spent: Partial<Record<Category, number>> = {};
  for (const t of data.transactions) {
    if (monthKey(t.date) === month && t.date <= today) spent[t.category] = (spent[t.category] ?? 0) + t.amount;
  }

  const projected: Partial<Record<Category, number>> = { ...forecast.routineByCategory };
  for (const e of data.events) {
    if (!e.prediction || monthKey(e.startDate) !== month || !isUpcoming(data, e, today)) continue;
    for (const item of e.prediction.items) projected[item.category] = (projected[item.category] ?? 0) + item.amount;
  }

  const categories = new Set([...Object.keys(spent), ...Object.keys(projected)] as Category[]);
  return [...categories]
    .map((category) => ({
      category,
      spent: Math.round(spent[category] ?? 0),
      projected: Math.round(projected[category] ?? 0),
    }))
    .filter((c) => c.spent + c.projected > 0)
    .sort((a, b) => b.spent + b.projected - (a.spent + a.projected));
}

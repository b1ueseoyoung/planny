// 한 달 예산 예측 계산. 돈 계산은 AI가 아니라 전부 여기 코드에서 한다.
import type {
  Adjustments,
  AppData,
  BudgetStatus,
  CalendarEvent,
  Category,
  EventPrediction,
  FixedExpense,
  ISODate,
  MonthForecast,
  MonthKey,
  MonthlyBudgets,
} from "./types";
import { addDays, addMonths, daysInMonth, diffDays, monthEnd, monthKey } from "./date";
import {
  DAILY_BASELINE_PRIOR_DAYS,
  hasDailyBaseline,
  normalizeDailyBaseline,
  type DailyBaseline,
} from "./daily-baseline";

/** 평소 생활비 평균을 낼 때 보는 기간 (일) */
export const ROUTINE_WINDOW_DAYS = 60;
/** 잔액이 예산의 이 비율보다 적으면 '빠듯함' */
export const TIGHT_RATIO = 0.1;

export interface ForecastOptions {
  /** 시뮬레이션: 카테고리별로 줄여볼 비율 */
  adjustments?: Adjustments;
  /** 아직 저장하지 않은 예측을 포함해서 계산 (추가 전/후 비교용) */
  extraEvent?: EventPrediction | null;
  /** 등록된 고정 지출 (결제일 기준으로 정확히 반영) */
  fixedExpenses?: FixedExpense[];
  /** 달마다 따로 설정한 예산 (해당 달에 값이 있으면 기본 예산 대신 사용) */
  monthlyBudgets?: MonthlyBudgets;
  /** 온보딩 성향 3문항 등으로 정한 하루 생활비 시작값(Prior). 실제 기록이 쌓일수록 서서히 비중이 줄어든다. */
  dailyBaseline?: DailyBaseline;
}

/** 특정 달에 적용할 예산 (달별 맞춤 예산 우선, 없으면 기본 예산) */
export function budgetForMonth(data: AppData, month: MonthKey, monthlyBudgets?: MonthlyBudgets): number {
  const custom = monthlyBudgets?.[month];
  return typeof custom === "number" && Number.isFinite(custom) && custom >= 0 ? custom : data.budget;
}

/** 예측 항목 금액 합계 */
export function predictionTotal(prediction: EventPrediction): number {
  return prediction.items.reduce((sum, item) => sum + item.amount, 0);
}

/** 일정 비용: 지난 일정은 연결된 거래의 합(actual), 다가오는 일정은 예측 합계(predicted) */
export function eventCost(
  data: AppData,
  event: CalendarEvent,
): { amount: number; kind: "actual" | "predicted" | "none" } {
  const actual = data.transactions
    .filter((t) => t.eventId === event.id)
    .reduce((sum, t) => sum + t.amount, 0);
  if (actual > 0) return { amount: actual, kind: "actual" };
  if (event.prediction) return { amount: predictionTotal(event.prediction), kind: "predicted" };
  return { amount: 0, kind: "none" };
}

/** 잔액으로 예산 상태 판단 */
export function budgetStatus(balance: number, budget: number): BudgetStatus {
  if (balance < 0) return "over";
  if (balance < budget * TIGHT_RATIO) return "tight";
  return "safe";
}

function normalizeTitle(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, "");
}

/** 특정 달의 고정 지출 결제일 (말일이 짧은 달은 그 달 말일로 맞춤) */
export function fixedExpenseDateInMonth(billingDay: number, month: MonthKey): ISODate {
  const clamped = Math.min(Math.max(1, Math.trunc(billingDay)), daysInMonth(month));
  return `${month}-${String(clamped).padStart(2, "0")}`;
}

/** 특정 날짜에 이미 해당 고정 지출이 실제 거래로 기록됐는지 확인 */
function isFixedExpensePaidInMonth(data: AppData, expense: FixedExpense, month: MonthKey, today: ISODate): boolean {
  const key = normalizeTitle(expense.title);
  return data.transactions.some(
    (t) =>
      monthKey(t.date) === month &&
      t.date <= today &&
      (normalizeTitle(t.merchant) === key || (t.category === expense.category && t.amount === expense.amount)),
  );
}

/** 기간 [from, to] 안에 결제일이 들어오는 활성 고정 지출 목록 */
export function fixedExpensesInRange(
  fixedExpenses: FixedExpense[],
  from: ISODate,
  to: ISODate,
): { date: ISODate; expense: FixedExpense }[] {
  const active = fixedExpenses.filter((f) => f.active && f.amount > 0);
  if (active.length === 0 || from > to) return [];

  const result: { date: ISODate; expense: FixedExpense }[] = [];
  let cursor = monthKey(from);
  const lastMonth = monthKey(to);
  while (cursor <= lastMonth) {
    for (const expense of active) {
      const date = fixedExpenseDateInMonth(expense.billingDay, cursor);
      if (date >= from && date <= to) result.push({ date, expense });
    }
    if (cursor === lastMonth) break;
    cursor = addMonths(cursor, 1);
  }
  return result;
}

/** 그 달에 아직 나가지 않은 고정 지출 (이번 달은 오늘부터, 다음 달 이후는 한 달 전체) */
export function remainingFixedExpenses(
  data: AppData,
  month: MonthKey,
  today: ISODate,
  fixedExpenses: FixedExpense[],
): { date: ISODate; expense: FixedExpense }[] {
  if (month < monthKey(today)) return [];
  const from = month === monthKey(today) ? today : `${month}-01`;
  return fixedExpensesInRange(fixedExpenses, from, monthEnd(month)).filter(
    ({ date, expense }) => !(date === today && isFixedExpensePaidInMonth(data, expense, month, today)),
  );
}

/**
 * 일정을 뺀 평소 생활비의 카테고리별 하루 평균 (최근 60일).
 * 기록이 60일보다 짧으면 실제 기록 기간으로 나눈다.
 * dailyBaseline(시작값)이 있으면 14일치 가중치(Prior)로 섞어, 첫날 지출 한 건으로 예측이 폭주하지 않게 한다.
 * 등록된 고정 지출과 겹치는 거래는 평균에서 제외해 이중 계산을 막는다.
 */
export function routineDailyAverage(
  data: AppData,
  today: ISODate,
  fixedExpenses: FixedExpense[] = [],
  dailyBaseline?: DailyBaseline,
): Partial<Record<Category, number>> {
  const activeFixed = fixedExpenses.filter((f) => f.active && f.amount > 0);
  const fixedTitles = new Set(activeFixed.map((f) => normalizeTitle(f.title)));
  const hasFixedSubscription = activeFixed.some((f) => f.category === "subscription");

  const from = addDays(today, -(ROUTINE_WINDOW_DAYS - 1));
  const sums: Partial<Record<Category, number>> = {};
  let earliest: ISODate | null = null;
  for (const t of data.transactions) {
    if (t.eventId || t.date < from || t.date > today) continue;
    if (!earliest || t.date < earliest) earliest = t.date;
    if (fixedTitles.has(normalizeTitle(t.merchant))) continue;
    if (hasFixedSubscription && t.category === "subscription") continue;
    sums[t.category] = (sums[t.category] ?? 0) + t.amount;
  }

  const prior = normalizeDailyBaseline(dailyBaseline);
  const usePrior = hasDailyBaseline(prior);

  if (!usePrior) {
    if (!earliest) return {};
    const days = diffDays(today, earliest) + 1;
    const result: Partial<Record<Category, number>> = {};
    for (const [category, sum] of Object.entries(sums) as [Category, number][]) {
      result[category] = sum / days;
    }
    return result;
  }

  const actualDays = earliest ? diffDays(today, earliest) + 1 : 0;
  const denom = DAILY_BASELINE_PRIOR_DAYS + actualDays;
  const categories = new Set<Category>([
    ...(Object.keys(prior) as Category[]),
    ...(Object.keys(sums) as Category[]),
  ]);
  const result: Partial<Record<Category, number>> = {};
  for (const category of categories) {
    const weighted = (prior[category] ?? 0) * DAILY_BASELINE_PRIOR_DAYS + (sums[category] ?? 0);
    if (weighted > 0) {
      result[category] = weighted / denom;
    }
  }
  return result;
}

/** 아직 오지 않은 일정인지 (오늘 일정은 실제 지출 기록이 없을 때만 예정으로 본다) */
export function isUpcoming(data: AppData, event: CalendarEvent, today: ISODate): boolean {
  if (event.startDate > today) return true;
  if (event.startDate < today) return false;
  return !data.transactions.some((t) => t.eventId === event.id);
}

/** 평소 생활비 하루 평균 (카테고리 합) */
export function routineDailyTotal(
  data: AppData,
  today: ISODate,
  fixedExpenses: FixedExpense[] = [],
  dailyBaseline?: DailyBaseline,
): number {
  return Object.values(routineDailyAverage(data, today, fixedExpenses, dailyBaseline)).reduce(
    (sum, perDay) => sum + (perDay ?? 0),
    0,
  );
}

/** 거래가 기록된 가장 이른 날짜 (기록이 없으면 null) */
export function earliestTransactionDate(data: AppData): ISODate | null {
  let earliest: ISODate | null = null;
  for (const t of data.transactions) {
    if (!earliest || t.date < earliest) earliest = t.date;
  }
  return earliest;
}

/** 하루치 돈: 오늘까지는 실제로 쓴 돈, 내일부터는 예상 금액 */
export interface DaySpend {
  date: ISODate;
  amount: number;
  kind: "actual" | "predicted";
  /** 합계에 포함된 실제 지출. 오늘 미결제 일정과 실지출이 섞여도 그래프에서 구분한다. */
  actualAmount: number;
  /** 이 날에 걸친 일정 */
  events: CalendarEvent[];
  /** 이 날이 소비 기록이 시작된 이후인지 (지난 날 중 기록 시작 전은 '무지출'이 아니라 '기록 없음') */
  hasRecord: boolean;
}

/**
 * 날짜별 돈 (캘린더 점, 주간 합계, 누적 그래프용).
 * 오늘은 실제 지출 + 아직 거래가 없는 오늘 일정·고정 지출, 내일부터는 평소 생활비 + 그날 시작하는 일정·고정 지출이다.
 * 여러 날 일정은 월말 예측과 맞추려고 비용을 시작일에 전부 잡는다.
 */
export function dailySpend(
  data: AppData,
  from: ISODate,
  to: ISODate,
  today: ISODate,
  fixedExpenses: FixedExpense[] = [],
  adjustments: Adjustments = {},
  dailyBaseline?: DailyBaseline,
): DaySpend[] {
  const dailyByCat = routineDailyAverage(data, today, fixedExpenses, dailyBaseline);
  let routine = 0;
  for (const [cat, perDay] of Object.entries(dailyByCat) as [Category, number][]) {
    const ratio = Math.min(Math.max(adjustments[cat] ?? 0, 0), 1);
    routine += perDay * (1 - ratio);
  }

  const earliest = earliestTransactionDate(data);
  const actual: Record<ISODate, number> = {};
  for (const t of data.transactions) {
    if (t.date < from || t.date > to) continue;
    actual[t.date] = (actual[t.date] ?? 0) + t.amount;
  }

  const fixedByDate = new Map<ISODate, number>();
  for (const { date, expense } of fixedExpensesInRange(fixedExpenses, from, to)) {
    if (date < today) continue;
    if (date === today && isFixedExpensePaidInMonth(data, expense, monthKey(date), today)) continue;
    fixedByDate.set(date, (fixedByDate.get(date) ?? 0) + expense.amount);
  }

  const totalDays = diffDays(to, from) + 1;
  if (totalDays <= 0) return [];

  const days: DaySpend[] = [];
  for (let i = 0; i < totalDays; i++) {
    const date = addDays(from, i);
    const events = data.events.filter((e) => e.startDate <= date && date <= e.endDate);
    const eventsCost = events
      .filter((e) => e.startDate === date && e.prediction && isUpcoming(data, e, today))
      .reduce((sum, e) => sum + predictionTotal(e.prediction!), 0);
    const fixedCost = fixedByDate.get(date) ?? 0;
    const actualAmount = date <= today ? actual[date] ?? 0 : 0;
    const hasRecord = date >= today || (earliest !== null && date >= earliest);
    if (date < today) {
      days.push({ date, amount: actualAmount, actualAmount, kind: "actual", events, hasRecord });
    } else if (date === today) {
      const pending = eventsCost + fixedCost;
      days.push({
        date,
        amount: actualAmount + pending,
        actualAmount,
        kind: pending > 0 ? "predicted" : "actual",
        events,
        hasRecord,
      });
    } else {
      days.push({
        date,
        amount: Math.round(routine + eventsCost + fixedCost),
        actualAmount,
        kind: "predicted",
        events,
        hasRecord,
      });
    }
  }
  return days;
}

/**
 * 한 달 예산 예측
 * - 지난 달: 실제로 쓴 돈만
 * - 이번 달: 오늘까지 쓴 돈 + 남은 날의 평소 생활비 + 남은 고정 지출 + 남은 일정 예상 비용
 * - 다음 달 이후: 한 달 치 평소 생활비 + 한 달 고정 지출 + 그 달 일정 예상 비용
 */
export function computeMonthForecast(
  data: AppData,
  month: MonthKey,
  today: ISODate,
  options: ForecastOptions = {},
): MonthForecast {
  const { adjustments = {}, extraEvent = null, fixedExpenses = [], monthlyBudgets, dailyBaseline } = options;
  const budget = budgetForMonth(data, month, monthlyBudgets);
  const currentMonth = monthKey(today);
  const phase = month < currentMonth ? "past" : month === currentMonth ? "current" : "future";

  // 1) 실제로 쓴 돈
  let spent = 0;
  if (phase !== "future") {
    for (const t of data.transactions) {
      if (monthKey(t.date) === month && t.date <= today) spent += t.amount;
    }
  }

  // 2) 남은 기간 평소 생활비 (변동 생활비만 조정 비율 적용)
  const remainingDays =
    phase === "current" ? diffDays(monthEnd(month), today) : phase === "future" ? daysInMonth(month) : 0;
  const routineByCategory: Partial<Record<Category, number>> = {};
  let routineProjected = 0;
  if (remainingDays > 0) {
    const daily = routineDailyAverage(data, today, fixedExpenses, dailyBaseline);
    for (const [category, perDay] of Object.entries(daily) as [Category, number][]) {
      const base = Math.round(perDay * remainingDays);
      if (base <= 0) continue;
      routineByCategory[category] = base;
      const ratio = Math.min(Math.max(adjustments[category] ?? 0, 0), 1);
      routineProjected += Math.round(base * (1 - ratio));
    }
  }

  // 2-b) 결제일 기준 남은 고정 지출 (조정 대상이 아님)
  for (const { expense } of remainingFixedExpenses(data, month, today, fixedExpenses)) {
    routineProjected += expense.amount;
    routineByCategory[expense.category] = (routineByCategory[expense.category] ?? 0) + expense.amount;
  }

  // 3) 남은 일정 예상 비용
  let eventsProjected = 0;
  if (phase !== "past") {
    for (const event of data.events) {
      if (monthKey(event.startDate) !== month || !event.prediction) continue;
      if (isUpcoming(data, event, today)) eventsProjected += predictionTotal(event.prediction);
    }
    if (extraEvent && monthKey(extraEvent.startDate) === month && extraEvent.startDate >= today) {
      eventsProjected += predictionTotal(extraEvent);
    }
  }

  const projectedBalance = Math.round(budget - (spent + routineProjected + eventsProjected));
  return {
    month,
    budget,
    spent: Math.round(spent),
    routineProjected,
    eventsProjected: Math.round(eventsProjected),
    projectedBalance,
    status: budgetStatus(projectedBalance, budget),
    routineByCategory,
  };
}


/** 잔액 개선분과 실제로 줄어드는 예산 초과액은 여유분이 생길 때 서로 다르다. */
export function compareBudgetScenario(baseline: MonthForecast, adjusted: MonthForecast) {
  return {
    savings: adjusted.projectedBalance - baseline.projectedBalance,
    overspendReduction: Math.max(0, -baseline.projectedBalance) - Math.max(0, -adjusted.projectedBalance),
  };
}

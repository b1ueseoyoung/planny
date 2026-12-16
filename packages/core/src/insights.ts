// 소비 패턴 분석: 최근 N일 동안 어디에, 언제, 얼마나 썼는지와 전월 비교·예측 정확도·월별 추이를 코드로 계산한다.
import type { AppData, Category, EventType, ISODate, MonthKey, MonthlyBudgets, Transaction } from "./types";
import { CATEGORY_LABEL } from "./categories";
import { addDays, addMonths, dayOfWeek, daysInMonth, monthKey, parseISODate } from "./date";
import { budgetForMonth, predictionTotal } from "./forecast";
import { formatCompact } from "./format";
import { josa } from "./korean";

export interface CategoryStat {
  category: Category;
  amount: number;
  /** 전체 대비 비율 (0~1) */
  share: number;
  /** 바로 앞 기간의 같은 카테고리 금액 */
  previous: number;
}

export interface MerchantStat {
  merchant: string;
  category: Category;
  count: number;
  amount: number;
}

export interface EventTypeStat {
  eventType: EventType;
  count: number;
  average: number;
}

export interface InsightReport {
  days: number;
  start: ISODate;
  end: ISODate;
  total: number;
  /** 바로 앞 같은 길이 기간의 지출 */
  previousTotal: number;
  /** 금액 큰 순 */
  byCategory: CategoryStat[];
  /** 요일별 하루 평균 지출 (0 = 일요일) */
  weekdayAverage: number[];
  /** 자주 간 곳 (교통·정기결제 제외) */
  topMerchants: MerchantStat[];
  /** 지난 일정의 종류별 평균 실제 지출 (전체 기록 기준) */
  eventTypes: EventTypeStat[];
  /** 화면 맨 위에 보여줄 한 줄 요약 */
  highlights: string[];
}

export interface MonthComparison {
  currentMonth: string;
  previousMonth: string;
  currentTotal: number;
  /** 지난달 같은 일자(1일~오늘 일자)까지 쓴 돈 */
  previousSameDayTotal: number;
  /** 지난달 전체 쓴 돈 */
  previousFullTotal: number;
  daysElapsed: number;
  byCategory: {
    category: Category;
    current: number;
    previous: number;
    diff: number;
  }[];
}

const sum = (list: Transaction[]) => list.reduce((s, t) => s + t.amount, 0);

function sumByCategory(list: Transaction[]): Partial<Record<Category, number>> {
  const result: Partial<Record<Category, number>> = {};
  for (const t of list) result[t.category] = (result[t.category] ?? 0) + t.amount;
  return result;
}

export function buildInsights(data: AppData, today: ISODate, days = 30): InsightReport {
  const start = addDays(today, -(days - 1));
  const prevStart = addDays(start, -days);
  const prevEnd = addDays(start, -1);

  const current = data.transactions.filter((t) => t.date >= start && t.date <= today);
  const previous = data.transactions.filter((t) => t.date >= prevStart && t.date <= prevEnd);
  const total = sum(current);
  const previousTotal = sum(previous);

  // 1) 카테고리별
  const cur = sumByCategory(current);
  const prev = sumByCategory(previous);
  const byCategory: CategoryStat[] = (Object.entries(cur) as [Category, number][])
    .map(([category, amount]) => ({
      category,
      amount,
      share: total > 0 ? amount / total : 0,
      previous: prev[category] ?? 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  // 2) 요일별 하루 평균
  const daySums = Array<number>(7).fill(0);
  const dayCounts = Array<number>(7).fill(0);
  for (let i = 0; i < days; i++) dayCounts[dayOfWeek(addDays(start, i))]++;
  for (const t of current) daySums[dayOfWeek(t.date)] += t.amount;
  const weekdayAverage = daySums.map((s, i) => (dayCounts[i] > 0 ? Math.round(s / dayCounts[i]) : 0));

  // 3) 자주 가는 곳
  const merchants = new Map<string, MerchantStat>();
  for (const t of current) {
    if (t.category === "transport" || t.category === "subscription") continue;
    const m = merchants.get(t.merchant) ?? { merchant: t.merchant, category: t.category, count: 0, amount: 0 };
    m.count += 1;
    m.amount += t.amount;
    merchants.set(t.merchant, m);
  }
  const topMerchants = [...merchants.values()].sort((a, b) => b.count - a.count || b.amount - a.amount).slice(0, 5);

  // 4) 일정 종류별 평균 (연결된 거래가 있는 지난 일정만)
  const spentByEvent = new Map<string, number>();
  for (const t of data.transactions) {
    if (t.eventId) spentByEvent.set(t.eventId, (spentByEvent.get(t.eventId) ?? 0) + t.amount);
  }
  const byType = new Map<EventType, { count: number; total: number }>();
  for (const e of data.events) {
    const spent = spentByEvent.get(e.id);
    if (!spent || e.startDate > today) continue;
    const agg = byType.get(e.eventType) ?? { count: 0, total: 0 };
    agg.count += 1;
    agg.total += spent;
    byType.set(e.eventType, agg);
  }
  const eventTypes = [...byType.entries()]
    .map(([eventType, { count, total: t }]) => ({ eventType, count, average: Math.round(t / count) }))
    .sort((a, b) => b.average - a.average);

  return {
    days,
    start,
    end: today,
    total,
    previousTotal,
    byCategory,
    weekdayAverage,
    topMerchants,
    eventTypes,
    highlights: buildHighlights(byCategory, weekdayAverage, previousTotal, days),
  };
}

/** 이번 달과 지난달을 나란히 비교한다 (같은 일자 기준 페이스 + 지난달 전체) */
export function buildMonthComparison(data: AppData, today: ISODate): MonthComparison {
  const currentMonth = monthKey(today);
  const previousMonth = addMonths(currentMonth, -1);
  const { d: todayDay } = parseISODate(today);
  const prevCutoffDay = Math.min(todayDay, daysInMonth(previousMonth));
  const prevCutoff = `${previousMonth}-${String(prevCutoffDay).padStart(2, "0")}`;

  const curTxs = data.transactions.filter((t) => monthKey(t.date) === currentMonth && t.date <= today);
  const prevFullTxs = data.transactions.filter((t) => monthKey(t.date) === previousMonth);
  const prevSameDayTxs = prevFullTxs.filter((t) => t.date <= prevCutoff);

  const curMap = sumByCategory(curTxs);
  const prevMap = sumByCategory(prevSameDayTxs);
  const cats = new Set([...Object.keys(curMap), ...Object.keys(prevMap)] as Category[]);

  const byCategory = [...cats]
    .map((category) => {
      const current = curMap[category] ?? 0;
      const previous = prevMap[category] ?? 0;
      return { category, current, previous, diff: current - previous };
    })
    .filter((c) => c.current > 0 || c.previous > 0)
    .sort((a, b) => Math.max(b.current, b.previous) - Math.max(a.current, a.previous));

  return {
    currentMonth,
    previousMonth,
    currentTotal: sum(curTxs),
    previousSameDayTotal: sum(prevSameDayTxs),
    previousFullTotal: sum(prevFullTxs),
    daysElapsed: todayDay,
    byCategory,
  };
}

/** 숫자에서 눈에 띄는 점 몇 가지를 문장으로 (규칙 기반) */
function buildHighlights(
  byCategory: CategoryStat[],
  weekdayAverage: number[],
  previousTotal: number,
  days: number,
): string[] {
  const lines: string[] = [];

  const top = byCategory[0];
  if (top) {
    lines.push(`가장 많이 쓴 곳은 ${josa(CATEGORY_LABEL[top.category], "이에요", "예요")} (전체의 ${Math.round(top.share * 100)}%)`);
  }

  if (previousTotal > 0) {
    const rise = [...byCategory].sort((a, b) => b.amount - b.previous - (a.amount - a.previous))[0];
    const diff = rise ? rise.amount - rise.previous : 0;
    if (rise && diff >= 10_000) {
      lines.push(`${josa(CATEGORY_LABEL[rise.category], "이", "가")} 이전 ${days}일보다 ${formatCompact(diff)}원 늘었어요`);
    }
  }

  const avg = (idx: number[]) => idx.reduce((s, i) => s + weekdayAverage[i], 0) / idx.length;
  const weekday = avg([1, 2, 3, 4, 5]);
  const weekend = avg([0, 6]);
  if (weekday > 0 && weekend >= weekday * 1.2) {
    lines.push(`주말엔 평일보다 하루에 ${(weekend / weekday).toFixed(1)}배 더 써요`);
  } else if (weekend > 0 && weekday >= weekend * 1.2) {
    lines.push(`평일에 주말보다 하루에 ${(weekday / weekend).toFixed(1)}배 더 써요`);
  }

  return lines;
}

export interface PredictionAccuracyEntry {
  eventId: string;
  title: string;
  startDate: ISODate;
  predicted: number;
  actual: number;
  /** actual - predicted (양수면 예상보다 더 씀, 음수면 덜 씀) */
  diff: number;
  /** 0~100 (100에 가까울수록 정확) */
  accuracyPercent: number;
}

export interface PredictionAccuracyReport {
  count: number;
  /** 평균 예측 정확도 (0~100, 비교 대상이 없으면 null) */
  averageAccuracy: number | null;
  totalPredicted: number;
  totalActual: number;
  entries: PredictionAccuracyEntry[];
}

/** 예측과 실제 지출이 모두 있는 일정들을 모아 예측 정확도를 계산한다 */
export function buildPredictionAccuracy(data: AppData, today: ISODate): PredictionAccuracyReport {
  const actualByEvent = new Map<string, number>();
  for (const t of data.transactions) {
    if (t.eventId && t.date <= today) {
      actualByEvent.set(t.eventId, (actualByEvent.get(t.eventId) ?? 0) + t.amount);
    }
  }

  const entries: PredictionAccuracyEntry[] = [];
  for (const e of data.events) {
    if (!e.prediction) continue;
    const actual = actualByEvent.get(e.id) ?? 0;
    const predicted = predictionTotal(e.prediction);
    if (actual <= 0 || predicted <= 0) continue;
    const diff = actual - predicted;
    const accuracyPercent = Math.max(0, Math.round((1 - Math.abs(diff) / Math.max(actual, predicted)) * 100));
    entries.push({
      eventId: e.id,
      title: e.title,
      startDate: e.startDate,
      predicted,
      actual,
      diff,
      accuracyPercent,
    });
  }

  entries.sort((a, b) => b.startDate.localeCompare(a.startDate));
  const totalPredicted = entries.reduce((sum, e) => sum + e.predicted, 0);
  const totalActual = entries.reduce((sum, e) => sum + e.actual, 0);
  const averageAccuracy =
    entries.length > 0
      ? Math.round(entries.reduce((sum, e) => sum + e.accuracyPercent, 0) / entries.length)
      : null;

  return {
    count: entries.length,
    averageAccuracy,
    totalPredicted,
    totalActual,
    entries,
  };
}

/** 기간 리포트·전월 비교·예측 정확도를 한두 문장의 자연스러운 요약으로 정리한다 */
export function buildNarrativeSummary(
  report: InsightReport,
  comparison: MonthComparison,
  accuracy: PredictionAccuracyReport,
): string {
  const parts: string[] = [];
  const top = report.byCategory[0];
  if (top) {
    parts.push(
      `최근 ${report.days}일 동안 ${josa(CATEGORY_LABEL[top.category], "을", "를")} 가장 많이 썼고(전체의 ${Math.round(top.share * 100)}%), 하루 평균 ${formatCompact(Math.round(report.total / Math.max(report.days, 1)))}원 페이스로 지출했어요.`,
    );
  }
  if (comparison.previousSameDayTotal > 0) {
    const diff = comparison.currentTotal - comparison.previousSameDayTotal;
    if (Math.abs(diff) >= 5_000) {
      parts.push(
        `이번 달은 지난달 같은 날까지보다 ${formatCompact(Math.abs(diff))}원 ${diff > 0 ? "빠른" : "여유 있는"} 속도예요.`,
      );
    } else {
      parts.push("이번 달은 지난달과 비슷한 속도로 지출하고 있어요.");
    }
  }
  if (accuracy.averageAccuracy !== null) {
    parts.push(`지금까지 끝난 일정 ${accuracy.count}건의 지출 예측 정확도는 평균 ${accuracy.averageAccuracy}%예요.`);
  }
  return parts.join(" ");
}

export interface MonthlyTrendPoint {
  month: MonthKey;
  /** "7월" */
  label: string;
  /** 해당 월 실제 지출 합계 (이번 달은 오늘까지) */
  spent: number;
  /** 해당 월 적용 예산 */
  budget: number;
  isCurrent: boolean;
}

/** 이번 달을 포함해 최근 N개월의 월별 실제 지출과 예산 추이를 계산한다 */
export function buildMonthlyTrend(
  data: AppData,
  today: ISODate,
  months = 6,
  monthlyBudgets?: MonthlyBudgets,
): MonthlyTrendPoint[] {
  const current = monthKey(today);
  const byMonth = new Map<MonthKey, number>();
  for (const t of data.transactions) {
    if (t.date > today) continue;
    const m = monthKey(t.date);
    byMonth.set(m, (byMonth.get(m) ?? 0) + t.amount);
  }

  const points: MonthlyTrendPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const m = addMonths(current, -i);
    points.push({
      month: m,
      label: `${Number(m.slice(5))}월`,
      spent: byMonth.get(m) ?? 0,
      budget: budgetForMonth(data, m, monthlyBudgets),
      isCurrent: m === current,
    });
  }
  return points;
}

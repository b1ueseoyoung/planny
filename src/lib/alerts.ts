// 홈 화면 스마트 알림 계산 (순수 함수).
// 예산 초과·임박 경고, 오늘·내일 큰 일정 리마인더, 곧 결제될 고정 지출, 실제 지출 미기록 지난 일정을 우선순위대로 정리한다.
import type { AppData, FixedExpense, ISODate, MonthForecast } from "./types";
import { addDays, dDayLabel } from "./date";
import { formatCompact, formatWon } from "./format";
import { fixedExpensesInRange, predictionTotal } from "./forecast";

export type AlertSeverity = "critical" | "warning" | "info";

export interface SmartAlert {
  id: string;
  severity: AlertSeverity;
  title: string;
  body: string;
  href: string;
  cta: string;
}

const BIG_EVENT_THRESHOLD = 30_000;

export function buildSmartAlerts(
  data: AppData,
  today: ISODate,
  forecast: MonthForecast,
  fixedExpenses: FixedExpense[] = [],
): SmartAlert[] {
  const alerts: SmartAlert[] = [];

  // 1) 이번 달 예산 초과 또는 90% 이상 소진 경고
  if (forecast.budget > 0) {
    if (forecast.projectedBalance < 0) {
      alerts.push({
        id: `budget-over-${forecast.month}`,
        severity: "critical",
        title: `예산보다 ${formatCompact(-forecast.projectedBalance)}원 넘칠 예상이에요`,
        body: "지금 생활비를 조금만 조정하면 월말 잔액을 다시 맞출 수 있어요.",
        href: `/simulate?month=${forecast.month}`,
        cta: "예산 조정하기",
      });
    } else if (forecast.projectedBalance <= forecast.budget * 0.1) {
      alerts.push({
        id: `budget-tight-${forecast.month}`,
        severity: "warning",
        title: `월말 예상 여유가 ${formatCompact(forecast.projectedBalance)}원뿐이에요`,
        body: "예산의 90% 이상 쓸 전망이에요. 줄일 수 있는 항목을 미리 살펴보세요.",
        href: `/simulate?month=${forecast.month}`,
        cta: "조정 미리보기",
      });
    }
  }

  // 2) 오늘·내일 다가오는 큰 일정 리마인더
  const tomorrow = addDays(today, 1);
  const imminentBigEvent = data.events
    .filter((e) => e.startDate >= today && e.startDate <= tomorrow && e.prediction)
    .map((e) => ({ event: e, amount: predictionTotal(e.prediction!) }))
    .filter((x) => x.amount >= BIG_EVENT_THRESHOLD)
    .sort((a, b) => b.amount - a.amount)[0];

  if (imminentBigEvent) {
    const { event, amount } = imminentBigEvent;
    const topTip = [...(event.prediction?.savingTips ?? [])].sort((a, b) => b.amount - a.amount)[0];
    alerts.push({
      id: `upcoming-${event.id}-${today}`,
      severity: "info",
      title: `${dDayLabel(event.startDate, today)} '${event.title}' · 예상 ${formatWon(amount)}`,
      body: topTip
        ? `절약 팁: ${topTip.label} (-${formatCompact(topTip.amount)}원)`
        : "일정 상세에서 항목별 예산과 비슷한 지난 지출을 확인할 수 있어요.",
      href: `/events/${event.id}`,
      cta: "일정 보기",
    });
  }

  // 3) 3일 이내 결제 예정 고정 지출
  const soonEnd = addDays(today, 3);
  const dueSoon = fixedExpensesInRange(fixedExpenses, today, soonEnd);
  if (dueSoon.length > 0) {
    const totalDue = dueSoon.reduce((sum, item) => sum + item.expense.amount, 0);
    const first = dueSoon[0];
    const names =
      dueSoon.length === 1
        ? `${first.expense.title}(${dDayLabel(first.date, today)})`
        : `${first.expense.title} 외 ${dueSoon.length - 1}건`;
    alerts.push({
      id: `fixed-due-${today}-${dueSoon.length}`,
      severity: "info",
      title: `3일 내 고정 지출 ${formatWon(totalDue)} 예정`,
      body: `${names} 결제가 곧 예정되어 있어요.`,
      href: "/settings",
      cta: "고정 지출 관리",
    });
  }

  // 4) 최근 7일 안에 끝났는데 실제 지출이 아직 연결되지 않은 일정 → 기록 유도
  const weekAgo = addDays(today, -7);
  const linkedEventIds = new Set(data.transactions.map((t) => t.eventId).filter((id): id is string => Boolean(id)));
  const unrecordedPast = data.events
    .filter((e) => e.endDate >= weekAgo && e.endDate < today && e.prediction && !linkedEventIds.has(e.id))
    .sort((a, b) => b.endDate.localeCompare(a.endDate))[0];

  if (unrecordedPast) {
    alerts.push({
      id: `unrecorded-${unrecordedPast.id}`,
      severity: "info",
      title: `'${unrecordedPast.title}' 실제 지출을 아직 안 적었어요`,
      body: "실제 쓴 돈을 연결해 두면 다음 예측 정확도가 더 좋아져요.",
      href: `/events/${unrecordedPast.id}`,
      cta: "지출 연결하기",
    });
  }

  return alerts;
}

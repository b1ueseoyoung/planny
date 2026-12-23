import Link from "next/link";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconArrowUpRight,
  IconCircleCheck,
  IconFlame,
} from "@tabler/icons-react";
import type { DailyBaseline } from "@planny/core/daily-baseline";
import type { Adjustments, AppData, FixedExpense, ISODate, MonthForecast, MonthlyBudgets } from "@planny/core/types";
import { monthEnd, monthKey, monthStart } from "@planny/core/date";
import { formatCompact, formatSignedWon } from "@planny/core/format";
import { dailySpend } from "@planny/core/forecast";
import { budgetStreak } from "@planny/core/home-summary";
import { StatusBadge, statusMessage } from "@/components/ui/StatusBadge";

const TILE = "rounded-3xl bg-surface p-4 ring-1 ring-line";

/** 예측 타일 묶음: 월말 예상 잔액(누적 그래프), 예산 초과 위험, 하루 예산 연속 기록 */
export function ForecastTiles({
  data,
  today,
  forecast,
  fixedExpenses = [],
  adjustments,
  monthlyBudgets,
  dailyBaseline,
}: {
  data: AppData;
  today: ISODate;
  forecast: MonthForecast;
  fixedExpenses?: FixedExpense[];
  adjustments?: Adjustments;
  monthlyBudgets?: MonthlyBudgets;
  dailyBaseline?: DailyBaseline;
}) {
  const isPast = forecast.month < monthKey(today);

  return (
    <section aria-label="예산 예측" className="grid grid-cols-2 gap-3">
      <BalanceTile
        data={data}
        today={today}
        forecast={forecast}
        fixedExpenses={fixedExpenses}
        adjustments={adjustments}
        dailyBaseline={dailyBaseline}
        isPast={isPast}
      />
      <RiskTile forecast={forecast} isPast={isPast} />
      <StreakTile data={data} today={today} monthlyBudgets={monthlyBudgets} />
    </section>
  );
}

function BalanceTile({
  data,
  today,
  forecast,
  fixedExpenses,
  adjustments,
  dailyBaseline,
  isPast,
}: {
  data: AppData;
  today: ISODate;
  forecast: MonthForecast;
  fixedExpenses: FixedExpense[];
  adjustments?: Adjustments;
  dailyBaseline?: DailyBaseline;
  isPast: boolean;
}) {
  const { month, projectedBalance, status, spent, routineProjected, eventsProjected } = forecast;
  const m = Number(month.slice(5));

  return (
    <div className={`${TILE} col-span-2`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink-2">{isPast ? `${m}월 남은 예산` : `${m}월 말 예상 잔액`}</p>
        <StatusBadge status={status} />
      </div>
      <p className="mt-1 text-[32px] font-bold leading-tight tracking-tight tabular-nums">
        {formatSignedWon(projectedBalance)}
      </p>
      <p className="text-sm text-ink-2">{statusMessage(status, projectedBalance)}</p>
      <ForecastChart
        data={data}
        today={today}
        forecast={forecast}
        fixedExpenses={fixedExpenses}
        adjustments={adjustments}
        dailyBaseline={dailyBaseline}
      />
      <dl className="mt-3 grid grid-cols-3 gap-2 rounded-2xl bg-surface-2 px-3 py-2.5 text-xs">
        <div>
          <dt className="flex items-center gap-1 text-muted">
            <span className="size-2 rounded-full bg-primary" aria-hidden />쓴 돈
          </dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-ink">{formatCompact(spent)}원</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-muted">
            <span className="size-2 rounded-full bg-series-3" aria-hidden />남은 생활비
          </dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-ink">{formatCompact(routineProjected)}원</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-muted">
            <span className="size-2 rounded-full bg-series-2" aria-hidden />예정 일정
          </dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-ink">{formatCompact(eventsProjected)}원</dd>
        </div>
      </dl>
      <p className="mt-2 text-[11px] text-muted">실선은 쓴 돈, 점선은 예상이에요. 가로 점선은 예산이에요.</p>
    </div>
  );
}

const W = 320;
const H = 120;
const TOP = 18;
const BOTTOM = 16;

/** 그 달 누적 지출 그래프 */
function ForecastChart({
  data,
  today,
  forecast,
  fixedExpenses,
  adjustments,
  dailyBaseline,
}: {
  data: AppData;
  today: ISODate;
  forecast: MonthForecast;
  fixedExpenses: FixedExpense[];
  adjustments?: Adjustments;
  dailyBaseline?: DailyBaseline;
}) {
  const { month, budget, spent, routineProjected, eventsProjected } = forecast;
  const days = dailySpend(data, monthStart(month), monthEnd(month), today, fixedExpenses, adjustments, dailyBaseline);
  const cumulative = [0];
  for (const d of days) cumulative.push(cumulative[cumulative.length - 1] + d.amount);

  const n = days.length;
  const actualCount = days.filter((d) => d.date <= today).length;
  const actualTotal = days.reduce((sum, d) => sum + d.actualAmount, 0);
  const todayPending = actualCount > 0 ? cumulative[actualCount] - actualTotal : 0;
  const total = cumulative[n];
  const max = Math.max(budget, total, 1) * 1.1;
  const x = (i: number) => (i / n) * (W - 8);
  const y = (v: number) => TOP + (1 - v / max) * (H - TOP - BOTTOM);
  const path = (from: number, to: number) =>
    cumulative
      .slice(from, to + 1)
      .map((v, k) => `${k === 0 ? "M" : "L"}${x(from + k).toFixed(1)},${y(v).toFixed(1)}`)
      .join(" ");

  // 오늘은 실제 지출과 미결제 일정이 함께 있을 수 있다. 실선은 실지출에서 멈춘다.
  const actualPath = actualCount > 0
    ? `${path(0, actualCount - 1)} L${x(actualCount).toFixed(1)},${y(actualTotal).toFixed(1)}`
    : "";
  const predictedPath = todayPending > 0
    ? `M${x(actualCount).toFixed(1)},${y(actualTotal).toFixed(1)} ${path(actualCount, n).replace(/^M/, "L")}`
    : actualCount < n ? path(actualCount, n) : "";
  const budgetY = y(budget);
  const endY = y(total);
  const endLabelY = endY + (endY < TOP + 10 ? 16 : -9);
  const budgetLabelY = budgetY - 6;
  const budgetLabelOnLeft = total > budget || Math.abs(endLabelY - budgetLabelY) < 16;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-3 w-full overflow-visible"
      role="img"
      aria-label={`누적 지출 ${formatCompact(total)}원 예상 (쓴 돈 ${formatCompact(spent)}원, 남은 생활비 ${formatCompact(routineProjected)}원, 예정 일정 ${formatCompact(eventsProjected)}원), 예산 ${formatCompact(budget)}원`}
    >
      <line x1={0} x2={W} y1={budgetY} y2={budgetY} stroke="var(--muted)" strokeDasharray="2 4" />
      <text
        x={budgetLabelOnLeft ? 0 : W}
        y={budgetLabelY}
        textAnchor={budgetLabelOnLeft ? "start" : "end"}
        fontSize={10}
        fill="var(--muted)"
      >
        예산 {formatCompact(budget)}
      </text>
      {actualPath && (
        <>
          <path d={`${actualPath} L${x(actualCount)},${y(0)} L0,${y(0)} Z`} fill="var(--primary)" opacity={0.14} />
          <path d={actualPath} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        </>
      )}
      {predictedPath && (
        <path d={predictedPath} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeDasharray="5 5" strokeLinecap="round" />
      )}
      {actualCount > 0 && (actualCount < n || todayPending > 0) && (
        <>
          <circle cx={x(actualCount)} cy={y(actualTotal)} r={4} fill="var(--surface)" stroke="var(--primary)" strokeWidth={2} />
          <text x={x(actualCount)} y={H - 2} textAnchor="middle" fontSize={10} fill="var(--muted)">
            오늘
          </text>
        </>
      )}
      <circle cx={x(n)} cy={endY} r={4.5} fill={total > budget ? "var(--critical)" : "var(--primary)"} />
      <text x={x(n) - 9} y={endLabelY} textAnchor="end" fontSize={11} fontWeight={700} fill="var(--ink)">
        {formatCompact(total)}
      </text>
    </svg>
  );
}

const RISK = {
  safe: { label: "낮음", steps: 1, bar: "bg-good", icon: IconCircleCheck, iconClass: "text-good" },
  tight: { label: "보통", steps: 2, bar: "bg-warning", icon: IconAlertCircle, iconClass: "text-warning" },
  over: { label: "높음", steps: 3, bar: "bg-critical", icon: IconAlertTriangle, iconClass: "text-critical" },
} as const;

/** 예산 초과 위험: 아이콘 + 3칸 막대 + 글자 (색만으로 구분하지 않음) */
function RiskTile({ forecast, isPast }: { forecast: MonthForecast; isPast: boolean }) {
  const { label, steps, bar, icon: Icon, iconClass } = RISK[forecast.status];

  return (
    <div className={TILE}>
      <p className="text-xs font-medium text-ink-2">예산 초과 위험</p>
      <p className="mt-2 flex items-center gap-1.5 text-2xl font-bold">
        <Icon size={22} className={iconClass} aria-hidden />
        {label}
      </p>
      <div className="mt-3 flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className={`h-2 flex-1 rounded-full ${i < steps ? bar : "bg-surface-2"}`} />
        ))}
      </div>
      {forecast.status !== "safe" && !isPast ? (
        <Link
          href={`/simulate?month=${forecast.month}`}
          className="mt-3 inline-flex items-center gap-0.5 text-xs font-semibold text-ink"
        >
          조정해 보기
          <IconArrowUpRight size={13} aria-hidden />
        </Link>
      ) : (
        <p className="mt-3 text-xs text-muted">{isPast ? "지난 달이에요" : "이대로면 괜찮아요"}</p>
      )}
    </div>
  );
}

/** 하루 예산 지킨 날 연속 기록 */
function StreakTile({
  data,
  today,
  monthlyBudgets,
}: {
  data: AppData;
  today: ISODate;
  monthlyBudgets?: MonthlyBudgets;
}) {
  const { streak, kept, passed, recent } = budgetStreak(data, today, monthlyBudgets);

  return (
    <div className="rounded-3xl bg-flame p-4 text-on-accent">
      <p className="flex items-center gap-1 text-xs font-semibold opacity-75">
        <IconFlame size={14} aria-hidden />
        하루 예산 지킨 날
      </p>
      <p className="mt-2 text-2xl font-bold">{streak > 0 ? `연속 ${streak}일` : "오늘부터 다시"}</p>
      <div className="mt-3 flex gap-1" role="img" aria-label={`최근 7일 중 ${recent.filter(Boolean).length}일 지킴`}>
        {recent.map((ok, i) => (
          <span key={i} className={`h-2 flex-1 rounded-full ${ok ? "bg-on-accent" : "bg-on-accent/20"}`} />
        ))}
      </div>
      <p className="mt-3 text-xs font-medium opacity-75">
        이번 달 {passed}일 중 {kept}일
      </p>
    </div>
  );
}

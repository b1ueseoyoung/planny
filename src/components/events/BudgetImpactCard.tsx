"use client";

import { IconArrowRight, IconHistory } from "@tabler/icons-react";
import type { EventPrediction } from "@planny/core/types";
import { useAppData } from "@/lib/store";
import { monthKey } from "@planny/core/date";
import { formatSignedWon, formatWon } from "@planny/core/format";
import { computeMonthForecast } from "@planny/core/forecast";
import { buildSuggestions } from "@planny/core/suggestions";
import { Card, CardTitle } from "@/components/ui/Card";
import { StatusBadge, statusMessage } from "@/components/ui/StatusBadge";
import { EventBudgetWhatIf, eventBudgetCategories } from "./EventBudgetWhatIf";

/** 이 일정을 추가하면 그 달 예상 잔액이 어떻게 바뀌는지 */
export function BudgetImpactCard({ prediction }: { prediction: EventPrediction }) {
  const { data, today, fixedExpenses, savedGoals, monthlyBudgets, excludedCategories, dailyBaseline } = useAppData();
  const month = monthKey(prediction.startDate);
  const adjustments = savedGoals[month];
  const before = computeMonthForecast(data, month, today, {
    fixedExpenses,
    adjustments,
    monthlyBudgets,
    dailyBaseline,
  });
  const after = computeMonthForecast(data, month, today, {
    fixedExpenses,
    adjustments,
    monthlyBudgets,
    dailyBaseline,
    extraEvent: prediction,
  });
  const suggestions = buildSuggestions(after, excludedCategories).slice(0, 3);
  // 예산 예측(computeMonthForecast)은 오늘부터의 일정만 더한다. 지난 날짜면 추가 전후가 같아서 이유를 알려준다.
  const isPast = prediction.startDate < today;
  const categories = eventBudgetCategories(after);

  return (
    <Card>
      <CardTitle right={<StatusBadge status={after.status} />}>{Number(month.slice(5))}월 예산에 미치는 영향</CardTitle>

      <div className="flex items-end gap-3">
        <div>
          <p className="text-xs text-muted">추가 전</p>
          <p className="text-base font-semibold text-ink-2 tabular-nums">{formatSignedWon(before.projectedBalance)}</p>
        </div>
        <IconArrowRight size={18} className="mb-1 text-muted" aria-hidden />
        <div>
          <p className="text-xs text-muted">추가 후 월말 예상 잔액</p>
          <p className="text-2xl font-bold tabular-nums">{formatSignedWon(after.projectedBalance)}</p>
        </div>
      </div>
      <p className="mt-2 text-sm text-ink-2">
        {after.status === "over"
          ? `예산을 ${formatWon(-after.projectedBalance)} 초과할 것 같아요`
          : statusMessage(after.status, after.projectedBalance)}
      </p>
      {isPast && (
        <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-xs text-ink-2">
          <IconHistory size={14} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          이미 지난 날짜의 일정이라 남은 예산 예측에는 넣지 않았어요. 앞으로의 일정이면 날짜를 확인해 주세요.
        </p>
      )}

      {!isPast && (categories.length > 0 ? (
        <EventBudgetWhatIf
          key={month}
          data={data}
          today={today}
          prediction={prediction}
          baseline={after}
          suggestions={suggestions}
          categories={categories}
          fixedExpenses={fixedExpenses}
          monthlyBudgets={monthlyBudgets}
          baseAdjustments={adjustments}
          dailyBaseline={dailyBaseline}
        />
      ) : (
        <p className="mt-4 rounded-xl bg-surface-2 px-3 py-2 text-xs text-ink-2">
          이 달에는 조정해 볼 남은 생활비 예측이 없어요.
        </p>
      ))}
    </Card>
  );
}

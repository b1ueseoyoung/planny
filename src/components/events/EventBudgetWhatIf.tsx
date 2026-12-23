"use client";

import { useId, useState } from "react";
import { ADJUSTABLE_CATEGORIES, CATEGORY_LABEL } from "@planny/core/categories";
import { computeMonthForecast, compareBudgetScenario } from "@planny/core/forecast";
import { formatSignedWon, formatWon } from "@planny/core/format";
import { budgetActionTip } from "@planny/core/suggestions";
import type { DailyBaseline } from "@planny/core/daily-baseline";
import type {
  Adjustments,
  AppData,
  Category,
  EventPrediction,
  FixedExpense,
  ISODate,
  MonthForecast,
  MonthlyBudgets,
  Suggestion,
} from "@planny/core/types";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";

/** 저장 전 일정은 그대로 포함하고, 앞으로의 생활비만 가정해서 줄여 본다. */
export function EventBudgetWhatIf({
  data,
  today,
  prediction,
  baseline,
  suggestions,
  categories,
  fixedExpenses,
  monthlyBudgets,
  baseAdjustments,
  dailyBaseline,
}: {
  data: AppData;
  today: ISODate;
  prediction: EventPrediction;
  baseline: MonthForecast;
  suggestions: Suggestion[];
  categories: Category[];
  fixedExpenses?: FixedExpense[];
  monthlyBudgets?: MonthlyBudgets;
  baseAdjustments?: Adjustments;
  dailyBaseline?: DailyBaseline;
}) {
  const id = useId();
  const [selected, setSelected] = useState<Category | null>(null);
  const [percent, setPercent] = useState(0);
  const category = selected && categories.includes(selected)
    ? selected
    : (categories.includes("delivery") ? "delivery" : categories[0]);
  const adjusted = percent === 0 ? baseline : computeMonthForecast(data, baseline.month, today, {
    extraEvent: prediction,
    fixedExpenses,
    monthlyBudgets,
    dailyBaseline,
    adjustments: { ...baseAdjustments, [category]: percent / 100 },
  });
  const { savings, overspendReduction } = compareBudgetScenario(baseline, adjusted);
  const actionTip = budgetActionTip(category, percent, baseline);

  return (
    <section aria-labelledby={`${id}-title`} className="mt-4 space-y-3 rounded-2xl bg-surface-2 p-3">
      <h3 id={`${id}-title`} className="text-sm font-semibold text-ink">생활비를 줄이면?</h3>
      <p className="text-xs text-ink-2">이 일정은 그대로 두고 앞으로 쓸 생활비만 조정해 보는 미리보기예요.</p>

      {suggestions.length > 0 && (
        <ul aria-label="추천 조정" className="flex flex-wrap gap-1.5">
          {suggestions.map((suggestion) => (
            <li key={suggestion.category}>
              <Button
                variant="ghost"
                aria-pressed={category === suggestion.category && percent === Math.round(suggestion.ratio * 100)}
                className="h-auto rounded-full px-2.5 py-1 text-xs ring-1 ring-line"
                onClick={() => {
                  setSelected(suggestion.category);
                  setPercent(Math.round(suggestion.ratio * 100));
                }}
              >
                {suggestion.label}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <label htmlFor={`${id}-category`} className="block text-xs font-medium text-ink-2">줄여 볼 항목</label>
      <select
        id={`${id}-category`}
        className="w-full rounded-xl bg-surface px-3 py-2 text-sm text-ink"
        value={category}
        onChange={(event) => setSelected(event.target.value as Category)}
      >
        {categories.map((item) => <option key={item} value={item}>{CATEGORY_LABEL[item]}</option>)}
      </select>
      <div className="flex justify-between gap-2 text-xs text-ink-2">
        <label htmlFor={`${id}-percent`}>줄일 비율</label>
        <span className="font-semibold tabular-nums text-ink">{percent}%</span>
      </div>
      <input
        id={`${id}-percent`}
        type="range"
        min={0}
        max={50}
        step={5}
        value={percent}
        aria-valuetext={`${percent}% 줄이기`}
        className="w-full accent-primary"
        onChange={(event) => setPercent(Number(event.target.value))}
      />

      <div aria-live="polite" className="rounded-xl bg-surface p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-ink-2">조정 후 월말 예상 잔액</p>
          <StatusBadge status={adjusted.status} />
        </div>
        <p className="mt-1 text-lg font-bold tabular-nums">{formatSignedWon(adjusted.projectedBalance)}</p>
        {savings > 0 && (
          <p className="mt-1 text-xs text-ink-2">
            {baseline.status === "over" && adjusted.status === "over"
              ? `예상 초과액을 ${formatWon(overspendReduction)} 줄여도 ${formatWon(-adjusted.projectedBalance)} 초과가 남아요.`
              : baseline.status === "over"
                ? `생활비를 ${formatWon(savings)} 아껴 예상 초과액을 없앨 수 있어요.`
                : `생활비를 ${formatWon(savings)} 아낄 수 있어요.`}
          </p>
        )}
        {actionTip && <p className="mt-2 text-sm text-ink">{actionTip}</p>}
      </div>
    </section>
  );
}

export function eventBudgetCategories(forecast: MonthForecast): Category[] {
  return ADJUSTABLE_CATEGORIES.filter((category) => (forecast.routineByCategory[category] ?? 0) > 0);
}

"use client";

// 조정 화면 본체. 이번 달/다음 달을 골라 카테고리·일정 절약을 시뮬레이션하고, 이 달 목표로 저장해 홈 예측에 반영한다.

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { IconBulb, IconCheck, IconLock, IconPigMoney, IconRotate, IconTargetArrow } from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { addMonths, monthKey } from "@planny/core/date";
import { budgetStatus, computeMonthForecast, isUpcoming } from "@planny/core/forecast";
import { buildSuggestions } from "@planny/core/suggestions";
import { ADJUSTABLE_CATEGORIES, CATEGORY_LABEL } from "@planny/core/categories";
import { formatCompact, formatWon } from "@planny/core/format";
import type { Adjustments, Category, MonthForecast, MonthKey, Suggestion } from "@planny/core/types";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { MonthToggle } from "./MonthToggle";
import { BalanceCompareCard } from "./BalanceCompareCard";
import { SuggestionChips } from "./SuggestionChips";
import { CategorySlider } from "./CategorySlider";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 주소의 ?month=YYYY-MM 을 읽어서 시뮬레이터를 연다. 주소의 달이 바뀌면 처음부터 다시 그린다. */
export function SimulateView() {
  const searchParams = useSearchParams();
  const param = searchParams.get("month");
  const initialMonth = param && MONTH_PATTERN.test(param) ? param : null;
  return <Simulator key={initialMonth ?? "default"} initialMonth={initialMonth} />;
}

function Simulator({ initialMonth }: { initialMonth: MonthKey | null }) {
  const {
    data,
    today,
    fixedExpenses,
    savedGoals,
    monthlyBudgets,
    excludedCategories,
    dailyBaseline,
    saveMonthGoal,
    clearMonthGoal,
    toggleExcludedCategory,
  } = useAppData();
  const thisMonth = monthKey(today);
  const nextMonth = addMonths(thisMonth, 1);
  const startMonth = initialMonth ?? thisMonth;

  const [month, setMonth] = useState<MonthKey>(startMonth);
  const [adjustments, setAdjustments] = useState<Adjustments>(() => savedGoals[startMonth] ?? {});
  const [pickedTips, setPickedTips] = useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = useState(false);

  const eventTips = useMemo(() => {
    const list: { key: string; eventTitle: string; label: string; amount: number }[] = [];
    for (const ev of data.events) {
      if (!ev.prediction || monthKey(ev.startDate) !== month || !isUpcoming(data, ev, today)) continue;
      ev.prediction.savingTips.forEach((tip, idx) => {
        if (tip.amount > 0) {
          list.push({ key: `${ev.id}:${idx}`, eventTitle: ev.title, label: tip.label, amount: tip.amount });
        }
      });
    }
    return list;
  }, [data, month, today]);

  const eventTipSaving = eventTips.reduce((sum, tip) => (pickedTips[tip.key] ? sum + tip.amount : sum), 0);

  const base = useMemo(
    () => computeMonthForecast(data, month, today, { fixedExpenses, monthlyBudgets, dailyBaseline }),
    [data, month, today, fixedExpenses, monthlyBudgets, dailyBaseline],
  );
  const simulated: MonthForecast = useMemo(() => {
    const f = computeMonthForecast(data, month, today, { fixedExpenses, monthlyBudgets, adjustments, dailyBaseline });
    if (eventTipSaving <= 0) return f;
    const eventsProjected = Math.max(0, f.eventsProjected - eventTipSaving);
    const projectedBalance = Math.round(f.budget - (f.spent + f.routineProjected + eventsProjected));
    return {
      ...f,
      eventsProjected,
      projectedBalance,
      status: budgetStatus(projectedBalance, f.budget),
    };
  }, [data, month, today, fixedExpenses, monthlyBudgets, adjustments, dailyBaseline, eventTipSaving]);
  const suggestions = useMemo(() => buildSuggestions(base, excludedCategories), [base, excludedCategories]);

  const categories = ADJUSTABLE_CATEGORIES.filter((c) => (base.routineByCategory[c] ?? 0) > 0);
  const hasAdjustments = Object.values(adjustments).some((ratio) => (ratio ?? 0) > 0);
  const hasSavedGoal = Boolean(savedGoals[month] && Object.values(savedGoals[month]).some((r) => (r ?? 0) > 0));
  const isPast = month < thisMonth;
  const monthOptions = [thisMonth, nextMonth].includes(month) ? [thisMonth, nextMonth] : [thisMonth, nextMonth, month];

  function changeMonth(next: MonthKey) {
    setMonth(next);
    setAdjustments(savedGoals[next] ?? {});
    setPickedTips({});
    setSavedNotice(false);
  }

  function setRatio(category: Category, ratio: number) {
    setSavedNotice(false);
    setAdjustments((prev) => ({ ...prev, [category]: ratio }));
  }

  function applyAll(list: Suggestion[]) {
    setSavedNotice(false);
    setAdjustments((prev) => {
      const next = { ...prev };
      for (const s of list) next[s.category] = s.ratio;
      return next;
    });
  }

  function handleSaveGoal() {
    saveMonthGoal(month, adjustments);
    setSavedNotice(true);
  }

  function handleClearGoal() {
    clearMonthGoal(month);
    setAdjustments({});
    setPickedTips({});
    setSavedNotice(false);
  }

  function handleToggleExcluded(category: Category) {
    const willExclude = !excludedCategories.includes(category);
    toggleExcludedCategory(category);
    if (willExclude) {
      setAdjustments((prev) => {
        if (!prev[category]) return prev;
        const next = { ...prev };
        delete next[category];
        return next;
      });
    }
  }

  const totalSaving = simulated.projectedBalance - base.projectedBalance;

  return (
    <div className="space-y-4 px-5">
      <MonthToggle options={monthOptions} value={month} thisMonth={thisMonth} onChange={changeMonth} />
      <BalanceCompareCard month={month} base={base} simulated={simulated} />

      {!isPast && (hasAdjustments || hasSavedGoal) && (
        <Card className="!p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <IconTargetArrow size={16} className="text-primary" aria-hidden />
                {Number(month.slice(5))}월 절약 목표로 저장
              </p>
              <p className="mt-0.5 text-xs text-muted">
                저장하면 홈 화면의 월말 예상 잔액과 그래프에도 이 절약 계획이 반영돼요.
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Button full onClick={handleSaveGoal} disabled={!hasAdjustments}>
              <IconCheck size={16} aria-hidden />
              {hasSavedGoal ? "목표 업데이트" : "이 달 목표로 저장"}
              {totalSaving > 0 ? ` (+${formatCompact(totalSaving)}원)` : ""}
            </Button>
            {hasSavedGoal && (
              <Button variant="secondary" onClick={handleClearGoal} className="shrink-0">
                목표 해제
              </Button>
            )}
          </div>
          {savedNotice && (
            <p role="status" className="mt-2 text-xs font-semibold text-good">
              {Number(month.slice(5))}월 절약 목표로 저장했어요. 홈 화면에서 바로 확인할 수 있어요.
            </p>
          )}
        </Card>
      )}

      {isPast ? (
        <Card>
          <p className="text-[15px] font-semibold text-ink">지난 달은 이미 끝나서 조정할 수 없어요</p>
          <p className="mt-1 text-sm text-ink-2">이번 달이나 다음 달을 골라 보세요.</p>
          <Button variant="secondary" className="mt-4" onClick={() => changeMonth(thisMonth)}>
            이번 달 보기
          </Button>
        </Card>
      ) : categories.length === 0 && eventTips.length === 0 ? (
        <Card className="text-center">
          <IconPigMoney size={32} className="mx-auto text-ink-2" aria-hidden />
          <p className="mt-2 text-[15px] font-semibold text-ink">아직 줄여 볼 생활비 기록이 없어요</p>
          <p className="mt-1 text-sm text-ink-2">소비 내역이 쌓이면 항목별로 줄여 볼 수 있어요.</p>
        </Card>
      ) : (
        <>
          {suggestions.length > 0 ? (
            <SuggestionChips
              suggestions={suggestions}
              adjustments={adjustments}
              onPick={(s) => setRatio(s.category, s.ratio)}
              onApplyAll={() => applyAll(suggestions)}
            />
          ) : (
            base.status === "safe" && (
              <Card className="flex gap-3">
                <IconBulb size={20} className="mt-0.5 shrink-0 text-ink-2" aria-hidden />
                <p className="text-sm text-ink-2">
                  이 달은 예산 안이라 꼭 줄이지 않아도 괜찮아요. 더 모으고 싶다면 아래에서 줄여 보세요.
                </p>
              </Card>
            )
          )}

          {eventTips.length > 0 && (
            <Card>
              <CardTitle>일정 지출 줄여 보기</CardTitle>
              <ul className="space-y-2">
                {eventTips.map((tip) => {
                  const checked = Boolean(pickedTips[tip.key]);
                  return (
                    <li key={tip.key}>
                      <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-surface-2 px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => setPickedTips((prev) => ({ ...prev, [tip.key]: e.target.checked }))}
                          className="size-4 accent-primary"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink">{tip.label}</p>
                          <p className="truncate text-xs text-muted">{tip.eventTitle}</p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-good">
                          −{formatWon(tip.amount)}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {categories.length > 0 && (
            <>
              <Card>
                <CardTitle
                  right={
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setAdjustments({});
                        setPickedTips({});
                        setSavedNotice(false);
                      }}
                      disabled={!hasAdjustments && eventTipSaving === 0}
                    >
                      <IconRotate size={16} aria-hidden />
                      초기화
                    </Button>
                  }
                >
                  항목별로 줄여 보기
                </CardTitle>
                <ul className="space-y-6">
                  {categories.map((category) => (
                    <CategorySlider
                      key={category}
                      category={category}
                      base={base.routineByCategory[category] ?? 0}
                      ratio={adjustments[category] ?? 0}
                      periodLabel={month === thisMonth ? "남은 기간 예상" : "한 달 예상"}
                      onChange={(ratio) => setRatio(category, ratio)}
                    />
                  ))}
                </ul>
              </Card>

              <Card>
                <CardTitle>
                  <span className="inline-flex items-center gap-1.5">
                    <IconLock size={15} className="text-muted" aria-hidden />
                    줄이기 어려운 항목 제외
                  </span>
                </CardTitle>
                <p className="mb-3 text-xs text-muted">
                  고른 항목은 홈과 조정 화면의 절약 제안에서 자동으로 빠져요.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ADJUSTABLE_CATEGORIES.map((category) => {
                    const excluded = excludedCategories.includes(category);
                    return (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={excluded}
                        onClick={() => handleToggleExcluded(category)}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${
                          excluded
                            ? "bg-primary-fill text-on-primary ring-primary-fill"
                            : "bg-surface-2 text-ink-2 ring-line hover:text-ink"
                        }`}
                      >
                        {CATEGORY_LABEL[category]}
                        {excluded ? " · 제외됨" : ""}
                      </button>
                    );
                  })}
                </div>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}

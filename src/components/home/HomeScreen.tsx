"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { IconChevronLeft, IconChevronRight, IconPlus, IconSearch, IconTargetArrow } from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { addMonths, formatMonthKo, isSupportedDate, monthKey, monthStart } from "@planny/core/date";
import { computeMonthForecast } from "@planny/core/forecast";
import { weekLabelKo, weekRange, weekSummary } from "@planny/core/home-summary";
import { buildSmartAlerts } from "@planny/core/alerts";
import { LinkButton } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { AlertBanner } from "./AlertBanner";
import { WeekHeroCard } from "./WeekHeroCard";
import { DayDetail } from "./DayDetail";
import { ForecastTiles } from "./ForecastTiles";
import { AiInsightCard } from "./AiInsightCard";
import { UpcomingEvents } from "./UpcomingEvents";
import { CategoryCards } from "./CategoryCards";
import { OnboardingSheet } from "./OnboardingSheet";

export function HomeScreen() {
  const { data, today, fixedExpenses, savedGoals, monthlyBudgets, excludedCategories, dailyBaseline, onboarded } = useAppData();
  // 일정 추가 후 /?date=YYYY-MM-DD 로 돌아오면 그 날짜를 보여준다 (이번 주가 아니면 달력을 펼친 채로)
  const dateParam = useSearchParams().get("date");
  const initialDate = isSupportedDate(dateParam) ? dateParam : today;
  const thisWeek = weekRange(today);
  const initialExpanded = initialDate < thisWeek.start || initialDate > thisWeek.end;

  const [expanded, setExpanded] = useState(initialExpanded);
  const [month, setMonth] = useState(() => monthKey(initialExpanded ? initialDate : today));
  const [selected, setSelected] = useState(initialDate);
  const [lastDateParam, setLastDateParam] = useState(dateParam);

  // Next 16(cacheComponents)은 떠난 화면을 <Activity>로 유지하므로, ?date=가 바뀌면 상태를 다시 맞춘다.
  if (dateParam !== lastDateParam) {
    setLastDateParam(dateParam);
    if (isSupportedDate(dateParam)) {
      const nextExpanded = dateParam < thisWeek.start || dateParam > thisWeek.end;
      setExpanded(nextExpanded);
      setMonth(monthKey(nextExpanded ? dateParam : today));
      setSelected(dateParam);
    }
  }

  const activeGoal = savedGoals[month];
  const hasActiveGoal = Boolean(activeGoal && Object.values(activeGoal).some((r) => (r ?? 0) > 0));
  const currentMonthGoal = savedGoals[monthKey(today)];

  const forecast = useMemo(
    () => computeMonthForecast(data, month, today, { fixedExpenses, adjustments: activeGoal, monthlyBudgets, dailyBaseline }),
    [data, month, today, fixedExpenses, activeGoal, monthlyBudgets, dailyBaseline],
  );
  const week = useMemo(
    () => weekSummary(data, today, fixedExpenses, currentMonthGoal, dailyBaseline),
    [data, today, fixedExpenses, currentMonthGoal, dailyBaseline],
  );
  const alerts = useMemo(
    () => buildSmartAlerts(data, today, forecast, fixedExpenses),
    [data, today, forecast, fixedExpenses],
  );

  function moveMonth(diff: number) {
    const next = addMonths(month, diff);
    if (!isSupportedDate(monthStart(next))) return;
    setMonth(next);
    setSelected(next === monthKey(today) ? today : monthStart(next));
  }

  /** 접으면 이번 주로 돌아온다 */
  function toggle() {
    if (expanded) {
      setMonth(monthKey(today));
      if (selected < thisWeek.start || selected > thisWeek.end) setSelected(today);
    }
    setExpanded(!expanded);
  }

  return (
    <div className="space-y-4 px-5 pt-5">
      <header className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm text-muted">
            <span className="font-bold text-primary">Planny</span>
            {data.userName !== "나" && ` · ${data.userName}님`}
          </p>
          <h1 className="text-2xl font-bold">{expanded ? formatMonthKo(month) : weekLabelKo(today)}</h1>
        </div>
        <div className="flex items-center gap-1.5">
          <Link
            href="/search"
            aria-label="일정 및 지출 검색"
            className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            <IconSearch size={19} aria-hidden />
          </Link>
          {expanded ? (
            <div className="flex gap-0.5">
              <button
                type="button"
                aria-label="이전 달"
                onClick={() => moveMonth(-1)}
                className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2"
              >
                <IconChevronLeft size={21} aria-hidden />
              </button>
              <button
                type="button"
                aria-label="다음 달"
                onClick={() => moveMonth(1)}
                className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2"
              >
                <IconChevronRight size={21} aria-hidden />
              </button>
            </div>
          ) : (
            <StatusBadge status={forecast.status} />
          )}
        </div>
      </header>

      <AlertBanner alerts={alerts} today={today} />

      {hasActiveGoal && (
        <Link
          href={`/simulate?month=${month}`}
          className="flex items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-2.5 text-xs ring-1 ring-primary/30 transition hover:bg-surface-2"
        >
          <span className="flex items-center gap-1.5 font-medium text-ink">
            <IconTargetArrow size={15} className="text-primary" aria-hidden />
            {Number(month.slice(5))}월 절약 목표가 예측에 반영되고 있어요
          </span>
          <span className="shrink-0 font-semibold text-primary">수정</span>
        </Link>
      )}

      <WeekHeroCard
        data={data}
        today={today}
        week={week}
        forecast={forecast}
        fixedExpenses={fixedExpenses}
        adjustments={activeGoal}
        monthlyBudgets={monthlyBudgets}
        dailyBaseline={dailyBaseline}
        selected={selected}
        expanded={expanded}
        onSelect={setSelected}
        onToggle={toggle}
      />
      <DayDetail date={selected} />
      <ForecastTiles
        data={data}
        today={today}
        forecast={forecast}
        fixedExpenses={fixedExpenses}
        adjustments={activeGoal}
        monthlyBudgets={monthlyBudgets}
        dailyBaseline={dailyBaseline}
      />
      <AiInsightCard
        data={data}
        today={today}
        week={week}
        forecast={forecast}
        excludedCategories={excludedCategories}
      />
      <UpcomingEvents />
      <CategoryCards data={data} today={today} forecast={forecast} />

      {/* 일정 추가 버튼: 하단 탭 위에 떠 있음 */}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-10 mx-auto flex w-full max-w-[440px] justify-end px-5 pb-[env(safe-area-inset-bottom)]">
        <LinkButton
          href={`/events/new?date=${selected}`}
          size="lg"
          className="pointer-events-auto rounded-full shadow-lg shadow-shadow"
        >
          <IconPlus size={20} aria-hidden />
          일정 추가
        </LinkButton>
      </div>

      {!onboarded && <OnboardingSheet />}
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { useAppData } from "@/lib/store";
import { buildInsights, buildMonthComparison, buildNarrativeSummary, buildPredictionAccuracy } from "@/lib/insights";
import { Card } from "@/components/ui/Card";
import { SummaryCard } from "./SummaryCard";
import { CategoryBreakdown } from "./CategoryBreakdown";
import { WeekdayPattern } from "./WeekdayPattern";
import { TopPlaces } from "./TopPlaces";
import { EventTypeAverages } from "./EventTypeAverages";
import { MonthCompareCard } from "./MonthCompareCard";
import { AccuracyCard } from "./AccuracyCard";

type PeriodMode = 30 | 90 | "compare";

const PERIOD_OPTIONS: { value: PeriodMode; label: string }[] = [
  { value: 30, label: "최근 30일" },
  { value: 90, label: "최근 3개월" },
  { value: "compare", label: "전월 비교" },
];

export function InsightsView() {
  const { data, today } = useAppData();
  const [mode, setMode] = useState<PeriodMode>(30);

  const days = mode === 90 ? 90 : 30;
  const report = useMemo(() => buildInsights(data, today, days), [data, today, days]);
  const comparison = useMemo(() => buildMonthComparison(data, today), [data, today]);
  const accuracy = useMemo(() => buildPredictionAccuracy(data, today), [data, today]);
  const narrative = useMemo(() => buildNarrativeSummary(report, comparison, accuracy), [report, comparison, accuracy]);

  return (
    <div className="space-y-4 px-5">
      <div role="tablist" aria-label="분석 기간" className="grid grid-cols-3 gap-1 rounded-2xl bg-surface-2 p-1">
        {PERIOD_OPTIONS.map((opt) => {
          const active = mode === opt.value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMode(opt.value)}
              className={`h-9 rounded-xl text-xs font-semibold transition ${
                active ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink-2"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {mode === "compare" ? (
        comparison.currentTotal === 0 && comparison.previousFullTotal === 0 ? (
          <Card>
            <p className="py-6 text-center text-sm text-muted">비교할 최근 두 달 소비 내역이 없어요</p>
          </Card>
        ) : (
          <>
            <MonthCompareCard comparison={comparison} />
            <AccuracyCard report={accuracy} />
            <EventTypeAverages report={report} />
          </>
        )
      ) : report.total === 0 ? (
        <Card>
          <p className="py-6 text-center text-sm text-muted">최근 {days}일 동안 기록된 지출이 없어요</p>
        </Card>
      ) : (
        <>
          <SummaryCard report={report} narrative={narrative} />
          <CategoryBreakdown report={report} />
          <WeekdayPattern report={report} />
          <TopPlaces report={report} />
          <AccuracyCard report={accuracy} />
          <EventTypeAverages report={report} />
        </>
      )}
    </div>
  );
}

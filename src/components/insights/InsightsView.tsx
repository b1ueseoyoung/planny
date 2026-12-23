"use client";

import { useEffect, useMemo, useState } from "react";
import { useAppData } from "@/lib/store";
import { CATEGORY_LABEL } from "@planny/core/categories";
import {
  buildInsights,
  buildMonthComparison,
  buildMonthlyTrend,
  buildNarrativeSummary,
  buildPredictionAccuracy,
} from "@planny/core/insights";
import type { AiCreditSummary } from "@/lib/api/ai-credits";
import type { InsightsAiResponse } from "@/lib/insights-ai";
import { Card } from "@/components/ui/Card";
import { SummaryCard } from "./SummaryCard";
import { MonthlyTrendCard } from "./MonthlyTrendCard";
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
  const { data, today, monthlyBudgets, auth } = useAppData();
  const [mode, setMode] = useState<PeriodMode>(30);
  const [coachingByDays, setCoachingByDays] = useState<Record<number, { summary: string; source: "ai" | "rules" }>>({});
  const [aiNoticeByDays, setAiNoticeByDays] = useState<Record<number, string | null>>({});
  const [aiLoading, setAiLoading] = useState(false);
  const [credits, setCredits] = useState<AiCreditSummary | null>(null);

  const canCallServerAi = auth.authenticated || (!auth.loading && !auth.serverConfigured);

  useEffect(() => {
    if (!auth.authenticated) return;
    let active = true;
    fetch("/api/ai/credits", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<AiCreditSummary>) : null))
      .then((summary) => {
        if (active && summary) setCredits(summary);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [auth.authenticated]);

  const days = mode === 90 ? 90 : 30;
  const report = useMemo(() => buildInsights(data, today, days), [data, today, days]);
  const comparison = useMemo(() => buildMonthComparison(data, today), [data, today]);
  const trend = useMemo(() => buildMonthlyTrend(data, today, 6, monthlyBudgets), [data, today, monthlyBudgets]);
  const accuracy = useMemo(() => buildPredictionAccuracy(data, today), [data, today]);
  const narrative = useMemo(() => buildNarrativeSummary(report, comparison, accuracy), [report, comparison, accuracy]);

  async function requestAiCoaching() {
    if (aiLoading || !narrative) return;
    if (!canCallServerAi) {
      setCoachingByDays((prev) => ({ ...prev, [days]: { summary: narrative, source: "rules" } }));
      setAiNoticeByDays((prev) => ({
        ...prev,
        [days]: "로그인하지 않은 상태라 서버 전송 없이 기기 안에서 규칙 요약을 보여드려요",
      }));
      return;
    }

    setAiLoading(true);
    try {
      const res = await fetch("/api/insights/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          days: report.days,
          total: report.total,
          previousTotal: report.previousTotal,
          topCategories: report.byCategory.slice(0, 4).map((c) => ({
            label: CATEGORY_LABEL[c.category],
            amount: c.amount,
            sharePercent: Math.round(c.share * 100),
          })),
          monthPaceDiff:
            comparison.previousSameDayTotal > 0 ? comparison.currentTotal - comparison.previousSameDayTotal : null,
          accuracyScore: accuracy.averageAccuracy,
          fallbackNarrative: narrative,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as InsightsAiResponse & { credits?: AiCreditSummary };
      if (json.credits) setCredits(json.credits);
      setCoachingByDays((prev) => ({ ...prev, [days]: { summary: json.summary, source: json.source } }));
      setAiNoticeByDays((prev) => ({ ...prev, [days]: json.notice }));
    } catch {
      setAiNoticeByDays((prev) => ({ ...prev, [days]: "AI 서버에 닿지 않아 기본 규칙 요약을 보여드려요" }));
    } finally {
      setAiLoading(false);
    }
  }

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
            <MonthlyTrendCard points={trend} />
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
          <SummaryCard
            report={report}
            narrative={narrative}
            aiCoaching={coachingByDays[days] ?? null}
            aiLoading={aiLoading}
            aiNotice={aiNoticeByDays[days] ?? null}
            aiCredits={auth.authenticated ? credits : null}
            onRequestAiCoaching={requestAiCoaching}
          />
          <MonthlyTrendCard points={trend} />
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

import { IconBulb, IconSparkles, IconTrendingDown, IconTrendingUp } from "@tabler/icons-react";
import type { InsightReport } from "@planny/core/insights";
import { formatCompact, formatWon } from "@planny/core/format";
import type { AiCreditSummary } from "@/lib/api/ai-credits";
import { Card } from "@/components/ui/Card";

/** 최근 N일 총지출, 이전 기간 대비 변화, 한 줄 요약(및 AI 코칭)과 눈에 띄는 점 */
export function SummaryCard({
  report,
  narrative,
  aiCoaching,
  aiLoading,
  aiNotice,
  aiCredits,
  onRequestAiCoaching,
}: {
  report: InsightReport;
  narrative?: string;
  aiCoaching?: { summary: string; source: "ai" | "rules" } | null;
  aiLoading?: boolean;
  aiNotice?: string | null;
  aiCredits?: AiCreditSummary | null;
  onRequestAiCoaching?: () => void;
}) {
  const diff = report.total - report.previousTotal;
  const more = diff > 0;
  const displayedNarrative = aiCoaching?.summary ?? narrative;

  return (
    <Card>
      <p className="text-sm font-medium text-ink-2">최근 {report.days}일 쓴 돈</p>
      <p className="mt-1 text-[40px] font-bold leading-tight tracking-tight">{formatWon(report.total)}</p>

      {report.previousTotal > 0 && diff !== 0 && (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-2">
          {more ? (
            <IconTrendingUp size={16} className="text-critical" aria-hidden />
          ) : (
            <IconTrendingDown size={16} className="text-good" aria-hidden />
          )}
          이전 {report.days}일보다 {formatCompact(Math.abs(diff))}원 {more ? "더 썼어요" : "덜 썼어요"}
        </p>
      )}

      {displayedNarrative && (
        <div className="mt-3 rounded-2xl bg-ai/10 px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-ai">
              <IconSparkles size={13} aria-hidden />
              {aiCoaching?.source === "ai" ? "AI 맞춤 코칭" : "소비 요약"}
            </span>
            <div className="flex items-center gap-1.5">
              {aiCredits && (
                <span className="text-[11px] font-semibold tabular-nums text-muted">
                  ✦ {aiCredits.monthlyRemaining}/{aiCredits.monthlyLimit}
                </span>
              )}
              {onRequestAiCoaching && (
                <button
                  type="button"
                  onClick={onRequestAiCoaching}
                  disabled={aiLoading}
                  className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-ai ring-1 ring-ai/25 transition hover:bg-ai/15 disabled:opacity-50"
                >
                  {aiLoading ? "정리 중…" : aiCoaching ? "다시 코칭" : "AI 코칭"}
                </button>
              )}
            </div>
          </div>
          <p className="mt-1.5 text-xs leading-5 text-ink">{displayedNarrative}</p>
          {aiNotice && <p className="mt-1.5 text-[11px] text-muted">{aiNotice}</p>}
        </div>
      )}

      {report.highlights.length > 0 && (
        <ul className="mt-3 space-y-2">
          {report.highlights.map((line) => (
            <li key={line} className="flex gap-2 rounded-2xl bg-surface-2 px-3 py-2.5 text-sm">
              <IconBulb size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

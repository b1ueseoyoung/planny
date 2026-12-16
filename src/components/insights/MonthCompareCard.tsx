import { IconTrendingDown, IconTrendingUp } from "@tabler/icons-react";
import type { MonthComparison } from "@planny/core/insights";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { formatCompact, formatWon } from "@planny/core/format";
import { Card, CardTitle } from "@/components/ui/Card";
import { CategoryIcon } from "@/components/ui/CategoryIcon";

/** 이번 달 vs 지난달 나란히 비교 카드 (같은 일자 기준 소비 페이스 비교) */
export function MonthCompareCard({ comparison }: { comparison: MonthComparison }) {
  const curM = Number(comparison.currentMonth.slice(5));
  const prevM = Number(comparison.previousMonth.slice(5));
  const diff = comparison.currentTotal - comparison.previousSameDayTotal;
  const more = diff > 0;
  const maxVal = Math.max(
    ...comparison.byCategory.flatMap((c) => [c.current, c.previous]),
    1,
  );

  return (
    <Card>
      <CardTitle>
        {curM}월 vs {prevM}월 비교
      </CardTitle>
      <p className="mb-3 text-xs text-muted">
        매달 1일~{comparison.daysElapsed}일까지 같은 기간을 나란히 비교해요.
      </p>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl bg-surface-2 p-3.5">
          <p className="text-xs text-muted">{prevM}월 (1~{comparison.daysElapsed}일)</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-ink-2">
            {formatWon(comparison.previousSameDayTotal)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">월 전체 {formatCompact(comparison.previousFullTotal)}원</p>
        </div>
        <div className="rounded-2xl bg-surface-2 p-3.5 ring-1 ring-primary/30">
          <p className="text-xs font-medium text-primary">{curM}월 (1~{comparison.daysElapsed}일)</p>
          <p className="mt-1 text-lg font-bold tabular-nums text-ink">{formatWon(comparison.currentTotal)}</p>
          {comparison.previousSameDayTotal > 0 && diff !== 0 && (
            <p className={`mt-0.5 flex items-center gap-0.5 text-[11px] font-semibold ${more ? "text-critical" : "text-good"}`}>
              {more ? <IconTrendingUp size={12} aria-hidden /> : <IconTrendingDown size={12} aria-hidden />}
              {formatCompact(Math.abs(diff))}원 {more ? "더 씀" : "덜 씀"}
            </p>
          )}
        </div>
      </div>

      {comparison.byCategory.length > 0 && (
        <ul className="mt-4 space-y-3">
          {comparison.byCategory.slice(0, 6).map((c) => (
            <li key={c.category} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-ink">
                  <CategoryIcon category={c.category} size={22} />
                  {CATEGORY_LABEL[c.category]}
                </span>
                <span className="tabular-nums text-ink-2">
                  {prevM}월 {formatCompact(c.previous)} → <b className="text-ink">{curM}월 {formatCompact(c.current)}</b>
                </span>
              </div>
              <div className="space-y-1 pl-7" aria-hidden>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-muted/60"
                    style={{ width: `${(c.previous / maxVal) * 100}%` }}
                  />
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${(c.current / maxVal) * 100}%` }}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

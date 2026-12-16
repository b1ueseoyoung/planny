import type { MonthlyTrendPoint } from "@planny/core/insights";
import { formatCompact } from "@planny/core/format";
import { Card, CardTitle } from "@/components/ui/Card";

/** 최근 6개월 월별 소비 금액과 예산 대비 초과 여부를 막대 그래프로 보여준다 */
export function MonthlyTrendCard({ points }: { points: MonthlyTrendPoint[] }) {
  const nonZero = points.filter((p) => p.spent > 0);
  if (nonZero.length === 0) return null;

  const maxVal = Math.max(
    ...points.map((p) => Math.max(p.spent, p.budget)),
    1,
  );
  const avg = Math.round(nonZero.reduce((sum, p) => sum + p.spent, 0) / nonZero.length);

  return (
    <Card>
      <CardTitle right={<span className="text-xs font-medium text-muted">월평균 {formatCompact(avg)}원</span>}>
        최근 {points.length}개월 소비 추이
      </CardTitle>

      <div className="mt-3 grid grid-cols-6 items-end gap-2 pt-2">
        {points.map((p) => {
          const heightPct = p.spent > 0 ? Math.max(8, Math.round((p.spent / maxVal) * 100)) : 4;
          const budgetPct = p.budget > 0 ? Math.min(100, Math.round((p.budget / maxVal) * 100)) : 0;
          const over = p.budget > 0 && p.spent > p.budget;

          return (
            <div key={p.month} className="flex flex-col items-center gap-1.5">
              <span className="text-[10px] font-medium tabular-nums text-ink-2">
                {p.spent > 0 ? formatCompact(p.spent) : "-"}
              </span>
              <div className="relative flex h-28 w-full items-end justify-center rounded-xl bg-surface-2 px-1.5 pb-1">
                {budgetPct > 0 && (
                  <div
                    aria-hidden
                    style={{ bottom: `${budgetPct}%` }}
                    className="pointer-events-none absolute inset-x-1 border-t border-dashed border-muted/60"
                  />
                )}
                <div
                  role="img"
                  aria-label={`${p.label} 지출 ${formatCompact(p.spent)}원`}
                  style={{ height: `${heightPct}%` }}
                  className={`w-full rounded-lg transition-all ${
                    p.spent === 0
                      ? "bg-line/50"
                      : over
                        ? "bg-critical"
                        : p.isCurrent
                          ? "bg-primary-fill"
                          : "bg-primary/55"
                  }`}
                />
              </div>
              <span className={`text-[11px] font-semibold ${p.isCurrent ? "text-primary" : "text-muted"}`}>
                {p.label}
              </span>
            </div>
          );
        })}
      </div>

      <p className="mt-3 flex items-center justify-between text-[11px] text-muted">
        <span>점선은 각 달 예산 기준이에요</span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <i className="inline-block size-2 rounded-full bg-primary-fill" />
            예산 안
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block size-2 rounded-full bg-critical" />
            초과
          </span>
        </span>
      </p>
    </Card>
  );
}

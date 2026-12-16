import Link from "next/link";
import { IconTargetArrow } from "@tabler/icons-react";
import type { PredictionAccuracyReport } from "@planny/core/insights";
import { formatDateKo } from "@planny/core/date";
import { formatCompact, formatWon } from "@planny/core/format";
import { Card, CardTitle } from "@/components/ui/Card";

/** 예상 지출 vs 실제 지출 정확도 리포트 카드 */
export function AccuracyCard({ report }: { report: PredictionAccuracyReport }) {
  return (
    <Card>
      <CardTitle
        right={
          report.averageAccuracy !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-ai/15 px-2.5 py-1 text-xs font-bold text-ai">
              <IconTargetArrow size={13} aria-hidden />
              평균 {report.averageAccuracy}%
            </span>
          )
        }
      >
        예측 정확도 (예상 vs 실제)
      </CardTitle>

      {report.count === 0 ? (
        <p className="text-xs leading-5 text-muted">
          아직 예상과 실제 지출이 함께 기록된 일정이 없어요. 끝난 일정 상세 화면에서 실제 지출을 연결하면 정확도를 보여드려요.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-surface-2 p-3">
              <p className="text-xs text-muted">예상 합계 ({report.count}건)</p>
              <p className="mt-1 text-base font-bold tabular-nums text-ink-2">{formatWon(report.totalPredicted)}</p>
            </div>
            <div className="rounded-2xl bg-surface-2 p-3">
              <p className="text-xs text-muted">실제 합계</p>
              <p className="mt-1 text-base font-bold tabular-nums text-ink">{formatWon(report.totalActual)}</p>
            </div>
          </div>

          <ul className="mt-4 divide-y divide-line">
            {report.entries.slice(0, 5).map((entry) => (
              <li key={entry.eventId} className="py-2.5 first:pt-0 last:pb-0">
                <Link href={`/events/${entry.eventId}`} className="group block">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium text-ink group-hover:text-primary">{entry.title}</p>
                    <span className="shrink-0 text-xs font-bold tabular-nums text-ai">{entry.accuracyPercent}%</span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted">
                    <span>{formatDateKo(entry.startDate, false)}</span>
                    <span className="tabular-nums">
                      예상 {formatCompact(entry.predicted)} → 실제{" "}
                      <b className={entry.diff > 0 ? "text-critical" : "text-good"}>
                        {formatCompact(entry.actual)}원
                      </b>
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

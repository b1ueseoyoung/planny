import { Card } from "@/components/ui/Card";
import { formatDateKo } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { findSimilar } from "@planny/core/predict/similar";
import type { EventPrediction, HistorySummary } from "@planny/core/types";

export function SimilarPastEvents({
  prediction,
  history,
}: {
  prediction: EventPrediction;
  history: HistorySummary;
}) {
  const { events } = findSimilar(prediction, history);
  if (events.length === 0) return null;

  return (
    <Card>
      <h2 className="font-semibold">비슷한 지난 일정</h2>
      <ul className="mt-3 space-y-2">
        {events.slice(0, 3).map((event) => (
          <li key={event.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{event.title}</p>
              <p className="text-xs text-muted">{formatDateKo(event.startDate)}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-xs text-muted">실제 지출</p>
              <p className="text-sm font-semibold tabular-nums">{formatWon(event.total)}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

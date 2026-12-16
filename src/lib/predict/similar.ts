import type { EventPrediction, HistorySummary } from "../types";
import { EVENT_TYPE_LABEL } from "../categories";

export type PastEvent = HistorySummary["pastEvents"][number];

/** "성수동"과 "성수"를 같은 곳으로 보도록 끝의 '동'을 떼고 비교 */
const placeKey = (place: string) => place.trim().replace(/동$/, "");

/** 같은 장소의 지난 일정, 없으면 같은 종류의 지난 일정 */
export function findSimilar(u: Pick<EventPrediction, "location" | "eventType">, history: HistorySummary): { events: PastEvent[]; what: string } {
  if (u.location) {
    const key = placeKey(u.location);
    const byPlace = history.pastEvents.filter((e) => {
      if (!e.location) return false;
      const other = placeKey(e.location);
      return Boolean(key && other && (other.includes(key) || key.includes(other)));
    });
    if (byPlace.length > 0) return { events: byPlace, what: `${u.location} 일정` };
  }
  const byType = history.pastEvents.filter((e) => e.eventType === u.eventType);
  return { events: byType, what: EVENT_TYPE_LABEL[u.eventType] };
}

// AI 예측에 넘길 과거 소비 요약 (평소 생활비 + 지난 일정의 실제 지출 + 예측 정확도 보정치)
import type { AppData, Category, HistorySummary, ISODate, PredictedItem } from "./types";
import { CATEGORY_LABEL } from "./categories";
import type { DailyBaseline } from "./daily-baseline";
import { diffDays } from "./date";
import { predictionTotal, routineDailyAverage } from "./forecast";

const MAX_PAST_EVENTS = 20;
const MIN_CALIBRATION_SAMPLES = 2;
const MIN_CALIBRATION_RATIO = 0.75;
const MAX_CALIBRATION_RATIO = 1.35;

export function buildHistorySummary(
  data: AppData,
  today: ISODate,
  dailyBaseline?: DailyBaseline,
): HistorySummary {
  const dailyAverageByCategory: Partial<Record<Category, number>> = {};
  for (const [category, perDay] of Object.entries(
    routineDailyAverage(data, today, [], dailyBaseline),
  ) as [Category, number][]) {
    dailyAverageByCategory[category] = Math.round(perDay);
  }

  let predictedSum = 0;
  let actualSum = 0;
  let calibrationSamples = 0;

  const pastEvents = data.events
    .filter((event) => event.endDate <= today)
    .map((event) => {
      // 연결된 거래를 카테고리별로 합쳐서 실제 지출 항목으로
      const byCategory: Partial<Record<Category, number>> = {};
      for (const t of data.transactions) {
        if (t.eventId === event.id) byCategory[t.category] = (byCategory[t.category] ?? 0) + t.amount;
      }
      const items: PredictedItem[] = (Object.entries(byCategory) as [Category, number][]).map(
        ([category, amount]) => ({ category, label: CATEGORY_LABEL[category], amount }),
      );
      const total = items.reduce((sum, item) => sum + item.amount, 0);
      const days = Math.max(1, diffDays(event.endDate, event.startDate) + 1);

      if (total > 0 && event.prediction) {
        const predicted = predictionTotal(event.prediction);
        if (predicted > 0) {
          predictedSum += predicted;
          actualSum += total;
          calibrationSamples++;
        }
      }

      return {
        id: event.id,
        title: event.title,
        startDate: event.startDate,
        days,
        location: event.location,
        eventType: event.eventType,
        total,
        items,
      };
    })
    .filter((event) => event.total > 0) // 실제 지출 기록이 있는 일정만
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .slice(0, MAX_PAST_EVENTS);

  const calibration =
    calibrationSamples >= MIN_CALIBRATION_SAMPLES && predictedSum > 0
      ? {
          ratio:
            Math.round(
              Math.min(MAX_CALIBRATION_RATIO, Math.max(MIN_CALIBRATION_RATIO, actualSum / predictedSum)) * 100,
            ) / 100,
          sampleCount: calibrationSamples,
        }
      : undefined;

  return calibration
    ? { dailyAverageByCategory, pastEvents, calibration }
    : { dailyAverageByCategory, pastEvents };
}

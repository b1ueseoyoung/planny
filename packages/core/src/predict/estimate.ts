// 이해한 일정(UnderstoodEvent)에 최종 금액을 정한다.
// 원칙: 문장에 명시한 본인 금액 → 비슷한 지난 일정 기록(기간·인원 비례 조정) → AI(또는 규칙)의 추정(과거 편차 보정). 계산은 전부 코드로.
import type { Category, EventPrediction, HistorySummary, PredictedItem } from "../types";
import { diffDays } from "../date";
import { formatWon } from "../format";
import { josa } from "../korean";
import type { UnderstoodEvent, Understander } from "./types";

import { findSimilar, type PastEvent } from "./similar";

const round100 = (n: number) => Math.round(n / 100) * 100;

/** 기간(일수)에 비례해 늘어나는 카테고리 */
const DAILY_SCALING_CATEGORIES = new Set<Category>(["meal", "cafe"]);
/** 내가 다 낼 때(payer="me") 인원수에 비례해 늘어나는 카테고리 */
const HEADCOUNT_SCALING_CATEGORIES = new Set<Category>(["meal", "cafe"]);

/**
 * 지난 일정들에서 이 카테고리에 쓴 금액의 평균 (기간이 다르면 일/박 단위로 비례 조정).
 * 그 카테고리에 쓴 적이 없으면 null.
 */
function scaledCategoryAverage(
  events: PastEvent[],
  category: Category,
  targetDays: number,
): { amount: number; scaledByDays: boolean } | null {
  const entries = events
    .map((e) => ({
      amount: e.items.filter((i) => i.category === category).reduce((sum, i) => sum + i.amount, 0),
      days: Math.max(1, e.days ?? 1),
    }))
    .filter((entry) => entry.amount > 0);
  if (entries.length === 0) return null;

  if (category === "lodging") {
    const targetNights = Math.max(0, targetDays - 1);
    if (targetNights === 0) return null;
    const perNight = entries
      .filter((e) => e.days > 1)
      .map((e) => e.amount / (e.days - 1));
    if (perNight.length === 0) return null;
    const avgPerNight = perNight.reduce((sum, a) => sum + a, 0) / perNight.length;
    const differed = entries.some((e) => e.days !== targetDays);
    return { amount: avgPerNight * targetNights, scaledByDays: differed };
  }

  if (DAILY_SCALING_CATEGORIES.has(category)) {
    const differed = entries.some((e) => e.days !== targetDays);
    if (differed) {
      const avgPerDay = entries.reduce((sum, e) => sum + e.amount / e.days, 0) / entries.length;
      return { amount: avgPerDay * targetDays, scaledByDays: true };
    }
  }

  const avg = entries.reduce((sum, e) => sum + e.amount, 0) / entries.length;
  return { amount: avg, scaledByDays: false };
}

/**
 * 과거 예상 vs 실제 편차(ratio = 실제/예상)를 완만하게(50% 감쇠) 반영할 보정 계수.
 * 표본이 2건 미만이거나 편차가 ±5% 미만이면 보정하지 않는다(1 반환).
 */
export function calibrationFactor(calibration: HistorySummary["calibration"]): number {
  if (!calibration || calibration.sampleCount < 2) return 1;
  const clamped = Math.min(1.35, Math.max(0.75, calibration.ratio));
  if (Math.abs(clamped - 1) < 0.05) return 1;
  return 1 + (clamped - 1) * 0.5;
}

export function estimateCosts(u: UnderstoodEvent, history: HistorySummary, by: Understander): EventPrediction {
  const similar = findSimilar(u, history);
  const eventDays = Math.max(1, diffDays(u.endDate, u.startDate) + 1);
  // 여행(목적지·이동수단이 매번 다름)이나 남이 내는 일정은 제외하되, 내가 다 내는 일정(payer="me")은 1인 평균 × 인원수로 활용한다
  const canUseHistory = u.eventType !== "travel" && u.payer !== "others" && similar.events.length > 0;
  const headcountScale = u.payer === "me" ? Math.max(1, u.headcount ?? 2) : 1;
  const calFactor = calibrationFactor(history.calibration);

  const fromHistory: string[] = [];
  const fromEstimate: string[] = [];
  const fromUser: string[] = [];
  let usedDayScaling = false;
  let usedHeadcountScaling = false;
  let usedCalibration = false;

  const items: PredictedItem[] = u.items.map((item) => {
    if (item.amountSource === "user") {
      fromUser.push(item.label);
      return { category: item.category, label: item.label, amount: item.estimate };
    }
    const average = canUseHistory ? scaledCategoryAverage(similar.events, item.category, eventDays) : null;
    if (average !== null) {
      let amount = average.amount;
      if (average.scaledByDays) usedDayScaling = true;
      if (headcountScale > 1 && HEADCOUNT_SCALING_CATEGORIES.has(item.category)) {
        amount *= headcountScale;
        usedHeadcountScaling = true;
      }
      fromHistory.push(item.label);
      return { category: item.category, label: item.label, amount: round100(amount) };
    }
    fromEstimate.push(item.label);
    if (calFactor !== 1) {
      usedCalibration = true;
      return { category: item.category, label: item.label, amount: round100(item.estimate * calFactor) };
    }
    return { category: item.category, label: item.label, amount: item.estimate };
  });

  const reasons: string[] = [];
  if (fromUser.length > 0) {
    reasons.push(`${josa(fromUser.join(", "), "은", "는")} 문장에 적은 금액이나 무료 조건을 그대로 반영했어요`);
  }
  if (fromHistory.length > 0) {
    const scaleNotes: string[] = [];
    if (usedDayScaling) scaleNotes.push(`${eventDays}일 기준`);
    if (usedHeadcountScaling) scaleNotes.push(`${headcountScale}명분 비례`);
    const suffix = scaleNotes.length > 0 ? ` (${scaleNotes.join(", ")})` : "";
    reasons.push(
      `${josa(fromHistory.join(", "), "은", "는")} 지난 ${similar.what} ${similar.events.length}번 평균${suffix}으로 잡았어요`,
    );
  }
  if (fromEstimate.length > 0) {
    reasons.push(`${josa(fromEstimate.join(", "), "은", "는")} ${by === "rules" ? "기본값" : "AI가 추정한 금액"}이에요`);
  }
  if (usedCalibration && history.calibration) {
    const diffPct = Math.round(Math.abs(history.calibration.ratio - 1) * 100);
    const direction = history.calibration.ratio > 1 ? "더 쓰는" : "덜 쓰는";
    reasons.push(
      `지난 일정 ${history.calibration.sampleCount}건에서 예상보다 평균 ${diffPct}% ${direction} 편이라 추정 금액을 보정했어요`,
    );
  }
  if (u.payer === "me" && u.headcount !== 1) {
    reasons.push(`내가 내기로 해서 ${u.headcount ? `${u.headcount}명` : "다른 사람"} 몫까지 넣었어요`);
  }
  if (u.payer === "others") reasons.push("다른 사람이 내는 부분은 뺐어요");
  if (u.eventType === "travel") {
    const lastTrip = history.pastEvents.find((e) => e.eventType === "travel");
    if (lastTrip) reasons.push(`참고로 지난 ${lastTrip.title}에 ${formatWon(lastTrip.total)}을 썼어요`);
  }
  reasons.push(...u.notes);

  return {
    title: u.title,
    startDate: u.startDate,
    endDate: u.endDate,
    eventType: u.eventType,
    location: u.location,
    people: u.people,
    items,
    reasons: [...new Set(reasons)].slice(0, 5),
    savingTips: u.savingTips,
  };
}

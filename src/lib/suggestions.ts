// 예산을 넘거나 빠듯할 때 "어떤 카테고리를 얼마나 줄이면 되는지" 제안
import type { Category, MonthForecast, Suggestion } from "./types";
import { ADJUSTABLE_CATEGORIES, CATEGORY_LABEL } from "./categories";
import { TIGHT_RATIO } from "./forecast";

const roundTo100 = (n: number) => Math.round(n / 100) * 100;

const ACTION_TIPS: Partial<Record<Category, string>> = {
  delivery: "다음 배달 주문 한 번은 집에 있는 재료로 한 끼를 만들어 보세요.",
  cafe: "다음 카페 방문 한 번은 집에서 커피나 차를 텀블러에 담아 가 보세요.",
  shopping: "급하지 않은 물건은 장바구니에 넣어 두고 하루 뒤에도 필요한지 확인해 보세요.",
  meal: "이번 주 외식 한 끼는 집에서 준비한 도시락으로 바꿔 보세요.",
  culture: "다음 유료 전시 관람 한 번은 동네 무료 전시로 바꿔 보세요.",
};

export function budgetActionTip(category: Category, percent: number, forecast: MonthForecast): string | undefined {
  if (percent <= 0 || (forecast.routineByCategory[category] ?? 0) <= 0) return;
  return ACTION_TIPS[category];
}

/**
 * 줄일 여지가 큰(남은 기간 예상 금액이 큰) 카테고리부터 30%씩 줄이기를 제안하고,
 * 30%로는 다 못 메우면 50%로 올린다.
 * 사용자가 "못 줄이는 항목"으로 제외한 카테고리는 제안에서 뺀다.
 */
export function buildSuggestions(
  forecast: MonthForecast,
  excludedCategories: readonly Category[] = [],
): Suggestion[] {
  if (forecast.status === "safe") return [];

  // 넘으면 0원까지, 빠듯하면 '여유' 기준(예산의 10%)까지 메울 금액
  const need =
    forecast.status === "over"
      ? -forecast.projectedBalance
      : forecast.budget * TIGHT_RATIO - forecast.projectedBalance;
  if (need <= 0) return [];

  const excluded = new Set(excludedCategories);
  const candidates = ADJUSTABLE_CATEGORIES.filter((category) => !excluded.has(category))
    .map((category) => ({
      category,
      base: forecast.routineByCategory[category] ?? 0,
    }))
    .filter((c) => c.base > 0)
    .sort((a, b) => b.base - a.base);

  const canCoverAt30 = candidates.reduce((sum, c) => sum + c.base * 0.3, 0) >= need;
  const ratio = canCoverAt30 ? 0.3 : 0.5;

  const result: Suggestion[] = [];
  let covered = 0;
  for (const { category, base } of candidates) {
    if (covered >= need) break;
    const amount = roundTo100(base * ratio);
    if (amount <= 0) continue;
    result.push({ category, ratio, amount, label: cutLabel(category, ratio) });
    covered += amount;
  }
  return result;
}

function cutLabel(category: Category, ratio: number) {
  return `${CATEGORY_LABEL[category]} ${Math.round(ratio * 100)}% 줄이기`;
}

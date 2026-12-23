// 신규 사용자의 첫날 예측 폭주를 막기 위한 '하루 생활비 시작값(Prior)'과 온보딩 3문항 정의.
// 실제 거래 기록이 쌓일수록 14일치 가중치(DAILY_BASELINE_PRIOR_DAYS)의 비중이 서서히 줄어 실제 평균으로 수렴한다.
import { CATEGORIES, type Category } from "./types";

/** 카테고리별 하루 예상 생활비 시작값 (원/일, 0 이상 정수) */
export type DailyBaseline = Partial<Record<Category, number>>;

/** 시작값에 부여하는 가상 일수 가중치. 기록이 14일 쌓이면 시작값과 실제 기록이 반반씩 섞인다. */
export const DAILY_BASELINE_PRIOR_DAYS = 14;

/** 시작값 카테고리당 최대 허용치 (원/일) */
const MAX_DAILY_CATEGORY_WON = 10_000_000;

const CATEGORY_SET: ReadonlySet<string> = new Set(CATEGORIES);

export type LunchChoice = "light" | "normal" | "generous";
export type CafeDeliveryChoice = "rare" | "sometimes" | "often";
export type TransportChoice = "walk" | "transit" | "taxi";

export interface SpendingQuizAnswers {
  lunch: LunchChoice;
  cafeDelivery: CafeDeliveryChoice;
  transport: TransportChoice;
}

export interface QuizOption<V extends string> {
  value: V;
  label: string;
  hint: string;
  daily: DailyBaseline;
}

export const LUNCH_OPTIONS: readonly QuizOption<LunchChoice>[] = [
  { value: "light", label: "집밥·도시락 위주", hint: "하루 약 6,000원", daily: { meal: 6_000 } },
  { value: "normal", label: "보통 외식·구내식당", hint: "하루 약 13,000원", daily: { meal: 13_000 } },
  { value: "generous", label: "외식·맛집 자주 감", hint: "하루 약 21,000원", daily: { meal: 21_000 } },
];

export const CAFE_DELIVERY_OPTIONS: readonly QuizOption<CafeDeliveryChoice>[] = [
  { value: "rare", label: "거의 안 써요", hint: "하루 약 3,000원", daily: { cafe: 1_500, delivery: 1_500 } },
  { value: "sometimes", label: "주 2~3번 정도", hint: "하루 약 10,000원", daily: { cafe: 4_500, delivery: 5_500 } },
  { value: "often", label: "거의 매일 시켜요", hint: "하루 약 19,000원", daily: { cafe: 7_500, delivery: 11_500 } },
];

export const TRANSPORT_OPTIONS: readonly QuizOption<TransportChoice>[] = [
  { value: "walk", label: "도보·재택 위주", hint: "하루 약 1,500원", daily: { transport: 1_500 } },
  { value: "transit", label: "지하철·버스 출퇴근", hint: "하루 약 4,000원", daily: { transport: 4_000 } },
  { value: "taxi", label: "택시·자가용 잦음", hint: "하루 약 10,000원", daily: { transport: 10_000 } },
];

export const DEFAULT_SPENDING_QUIZ_ANSWERS: SpendingQuizAnswers = {
  lunch: "normal",
  cafeDelivery: "sometimes",
  transport: "transit",
};

/** 온보딩 3단계 '첫 약속 담아 보기' 빠른 선택 예시 */
export const ONBOARDING_EVENT_PRESETS = [
  { id: "cafe", label: "카페 약속", text: "이번 주 토요일 친구랑 카페 약속" },
  { id: "dinner", label: "저녁 약속", text: "이번 주 토요일 친구랑 저녁 약속" },
  { id: "movie", label: "주말 영화", text: "이번 주 일요일 영화 보고 밥 먹기" },
  { id: "drinks", label: "모임·회식", text: "이번 주 금요일 친구들이랑 저녁 술자리" },
] as const;

function addDaily(target: DailyBaseline, addition: DailyBaseline) {
  for (const [category, amount] of Object.entries(addition) as [Category, number][]) {
    if (amount > 0) {
      target[category] = (target[category] ?? 0) + amount;
    }
  }
}

/**
 * 온보딩 3문항(부분 응답 포함)에서 하루 생활비 시작값을 계산한다.
 * 문항에 하나씩 답할 때마다 상자에 물건이 차오르도록 부분 응답도 지원한다.
 */
export function buildDailyBaseline(answers: Partial<SpendingQuizAnswers>): DailyBaseline {
  const result: DailyBaseline = {};
  if (answers.lunch) {
    const opt = LUNCH_OPTIONS.find((o) => o.value === answers.lunch);
    if (opt) addDaily(result, opt.daily);
  }
  if (answers.cafeDelivery) {
    const opt = CAFE_DELIVERY_OPTIONS.find((o) => o.value === answers.cafeDelivery);
    if (opt) addDaily(result, opt.daily);
  }
  if (answers.transport) {
    const opt = TRANSPORT_OPTIONS.find((o) => o.value === answers.transport);
    if (opt) addDaily(result, opt.daily);
  }
  return result;
}

/** 알 수 없는 키나 음수·비정상 숫자를 걸러 안전한 DailyBaseline을 만든다. */
export function normalizeDailyBaseline(raw: unknown): DailyBaseline {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: DailyBaseline = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!CATEGORY_SET.has(key)) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const rounded = Math.round(value);
    if (rounded <= 0) continue;
    result[key as Category] = Math.min(rounded, MAX_DAILY_CATEGORY_WON);
  }
  return result;
}

/** 하루 생활비 시작값의 총합 (원/일) */
export function dailyBaselineTotal(baseline?: DailyBaseline): number {
  if (!baseline) return 0;
  let total = 0;
  for (const amount of Object.values(baseline)) {
    if (typeof amount === "number" && Number.isFinite(amount) && amount > 0) {
      total += Math.round(amount);
    }
  }
  return total;
}

/** 유효한 시작값이 하나라도 설정돼 있는지 */
export function hasDailyBaseline(baseline?: DailyBaseline): boolean {
  return dailyBaselineTotal(baseline) > 0;
}

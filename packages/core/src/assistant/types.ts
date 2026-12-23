// AI 소비·일정 어시스턴트(챗봇) 타입 정의
import type {
  AppData,
  Category,
  EventPrediction,
  FixedExpense,
  ISODate,
  MonthKey,
  MonthlyBudgets,
  MonthlyGoals,
  PredictionSource,
} from "../types";

export type AssistantIntent =
  | "create_event"
  | "people"
  | "budget"
  | "spending"
  | "place_or_event"
  | "saving"
  | "upcoming"
  | "insights"
  | "overview";

export interface ChatLink {
  label: string;
  href: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

import type { DailyBaseline } from "../daily-baseline";

export interface AssistantContext {
  data: AppData;
  today: ISODate;
  fixedExpenses?: FixedExpense[];
  monthlyBudgets?: MonthlyBudgets;
  savedGoals?: MonthlyGoals;
  excludedCategories?: Category[];
  dailyBaseline?: DailyBaseline;
}

export interface SuggestedEventAction {
  prediction: EventPrediction;
  source: PredictionSource;
  month: MonthKey;
  estimatedTotal: number;
  projectedBalanceBefore: number;
  projectedBalanceAfter: number;
}

export interface ComputedAnswer {
  intent: AssistantIntent;
  /** 코드 계산만으로 완성된 친절한 한국어 답변 (AI 키가 없거나 실패할 때 그대로 사용) */
  reply: string;
  /** AI가 자연스럽게 문장을 다듬을 때 참고하는 최소 사실 요약 (원본 거래 내역 전체는 절대 넘기지 않음) */
  facts: Record<string, unknown>;
  /** 답변 근거로 바로 이동할 수 있는 앱 내 링크 */
  links: ChatLink[];
  /** 이어서 물어보기 좋은 추천 질문 2~3개 */
  followUps: string[];
}

export interface ChatRequest {
  question: string;
  today: ISODate;
  history?: ChatTurn[];
  data: AppData;
  fixedExpenses?: FixedExpense[];
  monthlyBudgets?: MonthlyBudgets;
  savedGoals?: MonthlyGoals;
  excludedCategories?: Category[];
  dailyBaseline?: DailyBaseline;
}

export interface ChatResponse {
  reply: string;
  intent: AssistantIntent;
  source: "ai" | "rules";
  notice: string | null;
  links: ChatLink[];
  followUps: string[];
  /** 채팅에서 일정을 추가해 달라고 요청했을 때 바로 저장할 수 있는 예측 카드 */
  suggestedEvent?: SuggestedEventAction;
}

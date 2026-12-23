// 로그아웃 때 기기에서 지우는 계정 데이터의 초기값과, 로그아웃·로그인 화면의 판단 규칙.
// 화면(React)과 떼어 두어 단독으로 테스트할 수 있게 한다.

import type { DailyBaseline } from "./daily-baseline";
import type { AppData, Category, FixedExpense, MonthlyBudgets, MonthlyGoals } from "./types";

export const DEFAULT_USER_NAME = "나";
export const DEFAULT_BUDGET = 1_200_000;

export interface EmptyPreferences {
  fixedExpenses: FixedExpense[];
  monthlyBudgets: MonthlyBudgets;
  savedGoals: MonthlyGoals;
  excludedCategories: Category[];
  dailyBaseline: DailyBaseline;
}

/** 로그아웃한 기기의 앱 데이터. 앞 계정의 이름과 예산도 남기지 않는다 */
export function createSignedOutData(): AppData {
  return { userName: DEFAULT_USER_NAME, budget: DEFAULT_BUDGET, transactions: [], events: [] };
}

/** 로그아웃한 기기의 보조 설정(고정 지출, 월별 목표·예산, 제외 카테고리, 생활비 시작값) */
export function createEmptyPreferences(): EmptyPreferences {
  return { fixedExpenses: [], monthlyBudgets: {}, savedGoals: {}, excludedCategories: [], dailyBaseline: {} };
}

export type AuthMode = "login" | "signup";

/**
 * "이 기기의 데이터를 서버로 올리기" 값. 사용자가 직접 바꿨다면(choice가 null이 아니면) 탭을 바꿔도 그 값을 따르고,
 * 건드리지 않았다면 로그인은 끄고(서버 데이터를 덮어쓰지 않게) 가입은 켠다.
 */
export function resolveUploadLocal(choice: boolean | null, mode: AuthMode): boolean {
  return choice ?? mode === "signup";
}

export interface SaveState {
  /** 서버에 저장하지 못했다는 오류가 남아 있음 */
  syncError: string | null;
  /** 로그아웃 직전에 예약된 저장을 마저 보냈는데 실패함 */
  flushFailed: boolean;
  /** 아직 끝나지 않은 저장 요청 수 */
  inFlight: number;
  /** 아직 서버에 보내지 못해 대기열에 남은 변경 수 */
  pendingCount?: number;
}

/** 서버에 저장되지 않은 변경이 있을 수 있는지. 있으면 지우기 전에 사용자에게 묻는다 */
export function hasUnsavedChanges({ syncError, flushFailed, inFlight, pendingCount = 0 }: SaveState): boolean {
  return syncError !== null || flushFailed || inFlight > 0 || pendingCount > 0;
}

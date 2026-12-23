// 앱 데이터 스토어가 실행 환경(웹, 모바일 앱)에 맡기는 일의 약속.
// 스토어는 "저장해", "서버에 보내"만 말하고, 실제 방법은 환경마다 이 모양대로 만들어 끼운다.

import type { DailyBaseline } from "./daily-baseline";
import type {
  AppData,
  CalendarEvent,
  Category,
  FixedExpense,
  MonthlyBudgets,
  MonthlyGoals,
  Transaction,
} from "./types";

export interface AuthUser {
  email: string;
  userName: string;
  budget: number;
}

/** 거래와 일정 말고 계정에 함께 저장하는 보조 설정 */
export interface UserPreferences {
  fixedExpenses: FixedExpense[];
  monthlyBudgets: MonthlyBudgets;
  savedGoals: MonthlyGoals;
  excludedCategories: Category[];
  /** 온보딩 성향 등으로 정한 하루 생활비 시작값 (원/일) */
  dailyBaseline?: DailyBaseline;
}

/**
 * 기기 저장소. 첫 화면을 그릴 때 바로 읽어야 해서 동기 함수다.
 * 저장소를 못 쓰는 환경이면 예외를 던지고, 스토어가 기본값으로 넘어간다.
 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type ApiFailure =
  /** 서버가 거절함. message는 서버가 준 안내(없으면 null) */
  | { ok: false; reason: "http"; status: number; message: string | null }
  /** 서버에 닿지 못함 */
  | { ok: false; reason: "network" }
  /** 성공이라고 답했지만 본문을 읽을 수 없음 */
  | { ok: false; reason: "bad-body" };

export type ApiResult<T = void> = { ok: true; data: T } | ApiFailure;

export interface SessionCheck {
  /** 이 환경에 API 서버가 연결돼 있는지 */
  serverConfigured: boolean;
  /** false면 서버가 잠깐 응답하지 않은 것이라 로그인 여부를 알 수 없다 */
  confirmed: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

/** 서버 통신. 어떤 함수도 예외를 던지지 않고 실패를 값으로 돌려준다 */
export interface PlannyApi {
  /** 세션을 아예 확인하지 못하면 null */
  getSession(): Promise<SessionCheck | null>;
  login(input: { email: string; password: string }): Promise<ApiResult<AuthUser | null>>;
  signup(input: { email: string; password: string; userName: string | null }): Promise<ApiResult<AuthUser | null>>;
  logout(): Promise<ApiResult>;
  deleteAccount(): Promise<ApiResult>;
  /** 성공하면 다른 기기의 로그인은 모두 끝나고, 이 기기의 로그인은 이어진다 */
  changePassword(input: { currentPassword: string; newPassword: string }): Promise<ApiResult>;
  updateProfile(patch: { userName?: string; budget?: number }): Promise<ApiResult<AuthUser>>;
  getAppData(): Promise<ApiResult<AppData>>;
  /** 서버의 전체 데이터를 바꾸고, 서버 id가 붙은 결과를 돌려준다 */
  replaceAppData(data: AppData): Promise<ApiResult<AppData>>;
  getPreferences(): Promise<ApiResult<Partial<UserPreferences>>>;
  savePreferences(preferences: UserPreferences): Promise<ApiResult>;
  createEvent(event: Omit<CalendarEvent, "id">): Promise<ApiResult<CalendarEvent>>;
  updateEvent(id: string, event: Omit<CalendarEvent, "id">): Promise<ApiResult>;
  /** 서버에 이미 없으면(404) 성공으로 본다 */
  deleteEvent(id: string): Promise<ApiResult>;
  createTransaction(tx: Omit<Transaction, "id">): Promise<ApiResult<Transaction>>;
  updateTransaction(id: string, tx: Omit<Transaction, "id">): Promise<ApiResult>;
  /** 서버에 이미 없으면(404) 성공으로 본다 */
  deleteTransaction(id: string): Promise<ApiResult>;
}

export interface AppPlatform {
  storage: KeyValueStorage;
  api: PlannyApi;
  /** 되돌릴 수 없는 일을 하기 전에 묻는다. 사용자가 계속하기를 고르면 true */
  confirm(message: string): Promise<boolean>;
  randomUUID(): string;
  /** 현재 시각을 돌려준다 (테스트에서 자정 넘김을 재현할 때 바꿀 수 있다) */
  now?: () => Date;
  /** 화면이 다시 보이거나 네트워크가 돌아올 때 알림을 받는다 */
  subscribeForeground?: (listener: () => void) => () => void;
}

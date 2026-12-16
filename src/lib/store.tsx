"use client";

// 앱 데이터(예산·거래·일정)를 기기에 저장하고, 로그인돼 있으면 서버와 동기화한다.
// 저장, 통신, 확인창의 실제 방법은 platform으로 받는다. 웹 구현은 web/ 폴더에 있다.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  Adjustments,
  AppData,
  CalendarEvent,
  Category,
  EventPrediction,
  FixedExpense,
  ISODate,
  MonthKey,
  MonthlyBudgets,
  MonthlyGoals,
  PredictionSource,
  Transaction,
} from "@planny/core/types";
import type { ApiFailure, ApiResult, AppPlatform, AuthUser, KeyValueStorage, UserPreferences } from "@planny/core/platform";
import { isServerId } from "@planny/core/server-payload";
import { createMockData } from "@planny/core/mock-data";
import { todayISO } from "@planny/core/date";
import { createEmptyPreferences, createSignedOutData, hasUnsavedChanges } from "@planny/core/session-reset";

const STORAGE_KEY = "calendar-ai:data:v1";
const FIXED_EXPENSES_KEY = "planny:fixed-expenses:v1";
const MONTHLY_GOALS_KEY = "planny:monthly-goals:v1";
const MONTHLY_BUDGETS_KEY = "planny:monthly-budgets:v1";
const EXCLUDED_CATEGORIES_KEY = "planny:excluded-categories:v1";
const ONBOARDED_KEY = "planny:onboarded:v1";
const LOGOUT_UNSAVED_MESSAGE =
  "서버에 저장되지 않은 변경이 있어요. 로그아웃하면 이 기기에서 지워져요.\n그래도 로그아웃할까요?";

/** 서버에 보내는 중인 저장 요청 수. 로그아웃 때 아직 끝나지 않은 저장이 있는지 알려고 센다 */
const inflight = { count: 0 };

function tracked<T>(request: Promise<T>): Promise<T> {
  inflight.count += 1;
  return request.finally(() => {
    inflight.count -= 1;
  });
}

/** 실패를 화면에 보여줄 문장으로 바꾼다. 서버가 준 안내가 있으면 그것을 쓴다 */
function failureMessage(failure: ApiFailure, fallback: string, unreachable = fallback): string {
  return failure.reason === "http" ? (failure.message ?? fallback) : unreachable;
}

export type NewTransactionInput = Omit<Transaction, "id">;
export type UpdateTransactionPatch = Partial<Omit<Transaction, "id">>;
export type UpdateEventPatch = Partial<Omit<CalendarEvent, "id">>;
export type NewFixedExpenseInput = Omit<FixedExpense, "id">;
export type UpdateFixedExpensePatch = Partial<Omit<FixedExpense, "id">>;

export interface OnboardingOptions {
  mode: "sample" | "fresh";
  userName?: string;
  budget?: number;
  transactions?: NewTransactionInput[];
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
}

export interface AuthState {
  serverConfigured: boolean;
  authenticated: boolean;
  loading: boolean;
  user: AuthUser | null;
  syncError: string | null;
  login: (email: string, password: string, uploadLocal: boolean) => Promise<AuthActionResult>;
  signup: (email: string, password: string, userName: string | undefined, uploadLocal: boolean) => Promise<AuthActionResult>;
  logout: () => Promise<AuthActionResult>;
  deleteAccount: () => Promise<AuthActionResult>;
  uploadLocalDataToServer: () => Promise<AuthActionResult>;
  pullFromServer: () => Promise<AuthActionResult>;
}

interface AppDataContextValue {
  data: AppData;
  today: ISODate;
  fixedExpenses: FixedExpense[];
  savedGoals: MonthlyGoals;
  monthlyBudgets: MonthlyBudgets;
  excludedCategories: Category[];
  onboarded: boolean;
  auth: AuthState;
  addEvent: (prediction: EventPrediction, source: PredictionSource) => CalendarEvent;
  updateEvent: (id: string, patch: UpdateEventPatch) => void;
  removeEvent: (id: string) => void;
  addTransaction: (input: NewTransactionInput) => Transaction;
  updateTransaction: (id: string, patch: UpdateTransactionPatch) => void;
  removeTransaction: (id: string) => void;
  importTransactions: (inputs: NewTransactionInput[]) => number;
  replaceAppData: (next: AppData) => void;
  setBudget: (budget: number) => void;
  setMonthBudget: (month: MonthKey, budget: number) => void;
  clearMonthBudget: (month: MonthKey) => void;
  toggleExcludedCategory: (category: Category) => void;
  setUserName: (name: string) => void;
  addFixedExpense: (input: NewFixedExpenseInput) => FixedExpense;
  updateFixedExpense: (id: string, patch: UpdateFixedExpensePatch) => void;
  removeFixedExpense: (id: string) => void;
  replaceFixedExpenses: (items: FixedExpense[]) => void;
  replaceBackupExtras: (extras: UserPreferences) => void;
  saveMonthGoal: (month: MonthKey, adjustments: Adjustments) => void;
  clearMonthGoal: (month: MonthKey) => void;
  completeOnboarding: (options: OnboardingOptions) => void;
  startFresh: () => void;
  reopenOnboarding: () => void;
  /** 저장된 데이터를 지우고 샘플 데이터로 다시 시작 */
  resetToMock: () => void;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

function loadOnboarded(storage: KeyValueStorage): boolean {
  try {
    const flag = storage.getItem(ONBOARDED_KEY);
    if (flag === "1") return true;
    if (flag === "0") return false;
    // 이미 저장된 데이터가 있는 기존 사용자는 온보딩을 건너뛴다
    return storage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}

function loadData(storage: KeyValueStorage, today: ISODate): AppData {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AppData;
  } catch {
    // 저장소를 못 쓰는 환경(시크릿 모드 등)이면 샘플 데이터로 시작
  }
  return createMockData(today);
}

function loadFixedExpenses(storage: KeyValueStorage): FixedExpense[] {
  try {
    const raw = storage.getItem(FIXED_EXPENSES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as FixedExpense[];
    }
  } catch {
    // 무시
  }
  return [];
}

function loadMonthlyGoals(storage: KeyValueStorage): MonthlyGoals {
  try {
    const raw = storage.getItem(MONTHLY_GOALS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as MonthlyGoals;
    }
  } catch {
    // 무시
  }
  return {};
}

function loadMonthlyBudgets(storage: KeyValueStorage): MonthlyBudgets {
  try {
    const raw = storage.getItem(MONTHLY_BUDGETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as MonthlyBudgets;
    }
  } catch {
    // 무시
  }
  return {};
}

function loadExcludedCategories(storage: KeyValueStorage): Category[] {
  try {
    const raw = storage.getItem(EXCLUDED_CATEGORIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as Category[];
    }
  } catch {
    // 무시
  }
  return [];
}

/** platform은 앱이 떠 있는 동안 바뀌지 않는 값이어야 한다. 바뀌면 세션 확인부터 다시 한다 */
export function AppDataStoreProvider({ platform, children }: { platform: AppPlatform; children?: ReactNode }) {
  const { storage, api, confirm, randomUUID } = platform;
  const [today] = useState(() => todayISO());
  const [data, setData] = useState<AppData>(() => loadData(storage, today));
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>(() => loadFixedExpenses(storage));
  const [savedGoals, setSavedGoals] = useState<MonthlyGoals>(() => loadMonthlyGoals(storage));
  const [monthlyBudgets, setMonthlyBudgets] = useState<MonthlyBudgets>(() => loadMonthlyBudgets(storage));
  const [excludedCategories, setExcludedCategories] = useState<Category[]>(() => loadExcludedCategories(storage));
  const [onboarded, setOnboarded] = useState<boolean>(() => loadOnboarded(storage));

  const [serverConfigured, setServerConfigured] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const prefsRef = useRef<UserPreferences>({
    fixedExpenses,
    monthlyBudgets,
    savedGoals,
    excludedCategories,
  });
  useEffect(() => {
    prefsRef.current = { fixedExpenses, monthlyBudgets, savedGoals, excludedCategories };
  }, [fixedExpenses, monthlyBudgets, savedGoals, excludedCategories]);
  const authRef = useRef(authenticated);
  useEffect(() => {
    authRef.current = authenticated;
  }, [authenticated]);
  const syncErrorRef = useRef(syncError);
  useEffect(() => {
    syncErrorRef.current = syncError;
  }, [syncError]);
  // 로그아웃·탈퇴 때마다 1씩 올린다. 요청을 보낼 때의 값과 응답 때의 값이 다르면 이전 세션의 늦은 응답이라 버린다
  const epochRef = useRef(0);
  const profileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 예약된 저장을 타이머를 기다리지 않고 바로 보내는 함수. 로그아웃 때 쓴다
  const profileFlushRef = useRef<(() => Promise<boolean>) | null>(null);
  const prefsFlushRef = useRef<(() => Promise<boolean>) | null>(null);

  useEffect(() => {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // 저장 실패는 무시 (화면은 계속 동작)
    }
  }, [storage, data]);

  useEffect(() => {
    try {
      storage.setItem(FIXED_EXPENSES_KEY, JSON.stringify(fixedExpenses));
    } catch {
      // 무시
    }
  }, [storage, fixedExpenses]);

  useEffect(() => {
    try {
      storage.setItem(MONTHLY_GOALS_KEY, JSON.stringify(savedGoals));
    } catch {
      // 무시
    }
  }, [storage, savedGoals]);

  useEffect(() => {
    try {
      storage.setItem(MONTHLY_BUDGETS_KEY, JSON.stringify(monthlyBudgets));
    } catch {
      // 무시
    }
  }, [storage, monthlyBudgets]);

  useEffect(() => {
    try {
      storage.setItem(EXCLUDED_CATEGORIES_KEY, JSON.stringify(excludedCategories));
    } catch {
      // 무시
    }
  }, [storage, excludedCategories]);

  useEffect(() => {
    try {
      storage.setItem(ONBOARDED_KEY, onboarded ? "1" : "0");
    } catch {
      // 무시
    }
  }, [storage, onboarded]);

  const pushPreferences = useCallback(
    async (payload: UserPreferences): Promise<boolean> => {
      if (!authRef.current) return true;
      const epoch = epochRef.current;
      const result = await tracked(api.savePreferences(payload));
      const stale = epoch !== epochRef.current;
      if (result.ok || (stale && result.reason === "http")) return true;
      if (!stale) setSyncError("보조 설정을 서버에 저장하지 못했어요.");
      return false;
    },
    [api],
  );

  const schedulePreferencesSync = useCallback(
    (next: UserPreferences) => {
      if (!authRef.current) return;
      if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
      prefsFlushRef.current = () => pushPreferences(next);
      prefsTimerRef.current = setTimeout(() => {
        prefsTimerRef.current = null;
        prefsFlushRef.current = null;
        void pushPreferences(next);
      }, 400);
    },
    [pushPreferences],
  );

  const pullFromServer = useCallback(async (): Promise<AuthActionResult> => {
    const epoch = epochRef.current;
    const [appResult, prefsResult] = await Promise.all([api.getAppData(), api.getPreferences()]);
    // 기다리는 동안 로그아웃됐다면 지운 데이터를 되살리지 않는다
    if (epoch !== epochRef.current) return { ok: false, error: "로그아웃돼서 서버 데이터를 불러오지 않았어요." };
    if (!appResult.ok) {
      const msg = failureMessage(appResult, "서버 데이터를 불러오지 못했어요.", "서버와 연결하지 못했어요.");
      setSyncError(msg);
      return { ok: false, error: msg };
    }
    if (!prefsResult.ok && prefsResult.reason === "bad-body") {
      const msg = "서버와 연결하지 못했어요.";
      setSyncError(msg);
      return { ok: false, error: msg };
    }
    setData(appResult.data);
    if (prefsResult.ok) {
      const prefs = prefsResult.data;
      setFixedExpenses(Array.isArray(prefs.fixedExpenses) ? prefs.fixedExpenses : []);
      setMonthlyBudgets(prefs.monthlyBudgets && typeof prefs.monthlyBudgets === "object" ? prefs.monthlyBudgets : {});
      setSavedGoals(prefs.savedGoals && typeof prefs.savedGoals === "object" ? prefs.savedGoals : {});
      setExcludedCategories(Array.isArray(prefs.excludedCategories) ? prefs.excludedCategories : []);
    }
    setSyncError(null);
    return { ok: true };
  }, [api]);

  const uploadAppData = useCallback(
    async (payload: AppData): Promise<AuthActionResult> => {
      const epoch = epochRef.current;
      const result = await tracked(api.replaceAppData(payload));
      if (epoch !== epochRef.current) return { ok: false, error: "로그아웃돼서 서버에 올리지 않았어요." };
      if (!result.ok) {
        const msg = failureMessage(result, "서버에 데이터를 올리지 못했어요.", "서버와 연결하지 못했어요.");
        setSyncError(msg);
        return { ok: false, error: msg };
      }
      setData(result.data);
      setSyncError(null);
      return { ok: true };
    },
    [api],
  );

  const uploadLocalDataToServer = useCallback(async (): Promise<AuthActionResult> => {
    const result = await uploadAppData(dataRef.current);
    if (result.ok) {
      await pushPreferences(prefsRef.current);
    }
    return result;
  }, [pushPreferences, uploadAppData]);

  // 앱 시작 시 서버 세션 확인 → 로그인 상태면 서버 데이터 불러오기
  useEffect(() => {
    let active = true;
    const epoch = epochRef.current;
    void (async () => {
      const session = await api.getSession();
      if (active && session && epoch === epochRef.current) {
        setServerConfigured(session.serverConfigured);
        if (!session.confirmed) {
          // 서버가 잠깐 응답하지 않은 것이지 로그아웃된 게 아니다. 자동으로 다시 불러오면 그사이 기기에서 바꾼 내용을 덮어써서 안내만 한다
          setSyncError("서버가 응답하지 않아 로그인 상태를 확인하지 못했어요. 잠시 뒤 새로고침해 주세요.");
        } else {
          setAuthenticated(session.authenticated);
          setUser(session.user);
          if (session.authenticated) await pullFromServer();
        }
      }
      if (active) setAuthLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [api, pullFromServer]);

  const login = useCallback(
    async (email: string, password: string, uploadLocal: boolean): Promise<AuthActionResult> => {
      const result = await api.login({ email, password });
      if (!result.ok) {
        return { ok: false, error: failureMessage(result, "로그인에 실패했어요.", "서버에 연결할 수 없어요.") };
      }
      setAuthenticated(true);
      authRef.current = true;
      setUser(result.data);
      setSyncError(null);
      // 처음 안내가 남아 있으면 '새로 시작'이 이 계정의 서버 데이터를 빈 데이터로 덮어쓸 수 있어서 닫는다
      setOnboarded(true);
      if (uploadLocal) {
        await uploadAppData(dataRef.current);
        await pushPreferences(prefsRef.current);
      } else {
        await pullFromServer();
      }
      return { ok: true };
    },
    [api, pullFromServer, pushPreferences, uploadAppData],
  );

  const signup = useCallback(
    async (
      email: string,
      password: string,
      userName: string | undefined,
      uploadLocal: boolean,
    ): Promise<AuthActionResult> => {
      const result = await api.signup({ email, password, userName: userName?.trim() || null });
      if (!result.ok) {
        return { ok: false, error: failureMessage(result, "회원가입에 실패했어요.", "서버에 연결할 수 없어요.") };
      }
      setAuthenticated(true);
      authRef.current = true;
      setUser(result.data);
      setSyncError(null);
      if (uploadLocal) {
        await uploadAppData({
          ...dataRef.current,
          userName: userName?.trim() || dataRef.current.userName,
        });
        await pushPreferences(prefsRef.current);
      } else {
        await pullFromServer();
      }
      return { ok: true };
    },
    [api, pullFromServer, pushPreferences, uploadAppData],
  );

  /** 예약된 저장 타이머를 취소한다. 다음 계정으로 저장 요청이 나가지 않게 로그아웃·탈퇴 때 쓴다 */
  const cancelScheduledSaves = useCallback(() => {
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
    profileTimerRef.current = null;
    prefsTimerRef.current = null;
    profileFlushRef.current = null;
    prefsFlushRef.current = null;
  }, []);

  /** 서버 세션이 끝난 뒤의 공통 정리. 기기 데이터는 건드리지 않는다 */
  const endSession = useCallback(() => {
    epochRef.current += 1;
    authRef.current = false;
    cancelScheduledSaves();
    setAuthenticated(false);
    setUser(null);
    setSyncError(null);
  }, [cancelScheduledSaves]);

  const logout = useCallback(async (): Promise<AuthActionResult> => {
    // 예약된 저장을 타이머를 기다리지 않고 먼저 보내 본다
    const pending = [profileFlushRef.current, prefsFlushRef.current].filter((f) => f !== null);
    cancelScheduledSaves();
    const results = await Promise.all(pending.map((flush) => flush()));
    const unsaved = hasUnsavedChanges({
      syncError: syncErrorRef.current,
      flushFailed: results.includes(false),
      inFlight: inflight.count,
    });
    if (unsaved && !(await confirm(LOGOUT_UNSAVED_MESSAGE))) {
      return { ok: false, error: "로그아웃을 취소했어요." };
    }

    // 쿠키가 안 지워졌는데 데이터만 지우면 새로고침 때 빈 데이터로 다시 로그인되니, 실패하면 아무것도 바꾸지 않는다
    const result = await api.logout();
    if (!result.ok) {
      return { ok: false, error: "로그아웃하지 못했어요. 연결을 확인하고 다시 시도해 주세요." };
    }

    endSession();
    const emptyData = createSignedOutData();
    const emptyPrefsValue = createEmptyPreferences();
    dataRef.current = emptyData;
    prefsRef.current = emptyPrefsValue;
    setData(emptyData);
    setFixedExpenses(emptyPrefsValue.fixedExpenses);
    setMonthlyBudgets(emptyPrefsValue.monthlyBudgets);
    setSavedGoals(emptyPrefsValue.savedGoals);
    setExcludedCategories(emptyPrefsValue.excludedCategories);
    // 다음 사람이 첫 방문처럼 처음 안내를 보게 한다
    setOnboarded(false);
    return { ok: true };
  }, [api, cancelScheduledSaves, confirm, endSession]);

  const deleteAccount = useCallback(async (): Promise<AuthActionResult> => {
    const result = await api.deleteAccount();
    if (!result.ok) {
      return { ok: false, error: failureMessage(result, "계정 탈퇴를 처리하지 못했어요.", "서버에 연결할 수 없어요.") };
    }
    // 탈퇴하면 이 기기의 데이터가 유일한 사본이라 지우지 않는다
    endSession();
    return { ok: true };
  }, [api, endSession]);

  const syncProfile = useCallback(
    (patch: { userName?: string; budget?: number }) => {
      if (!authRef.current) return;
      if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
      const send = async (): Promise<boolean> => {
        const epoch = epochRef.current;
        const result = await tracked(api.updateProfile(patch));
        if (epoch !== epochRef.current) return result.ok;
        if (result.ok) {
          setUser(result.data);
          setSyncError(null);
        } else {
          setSyncError(failureMessage(result, "프로필 저장에 실패했어요.", "서버와 동기화하지 못했어요."));
        }
        return result.ok;
      };
      profileFlushRef.current = send;
      profileTimerRef.current = setTimeout(() => {
        profileTimerRef.current = null;
        profileFlushRef.current = null;
        void send();
      }, 350);
    },
    [api],
  );

  /** 결과를 기다리지 않는 저장. 성공하면 남은 오류 안내를 지우고, 실패하면 이유를 알린다 */
  const reportSync = useCallback(async (request: Promise<ApiResult>, fallback: string) => {
    const result = await tracked(request);
    setSyncError(result.ok ? null : failureMessage(result, fallback));
  }, []);

  const addEvent = useCallback((prediction: EventPrediction, source: PredictionSource) => {
    const tempId = `evt_${randomUUID().slice(0, 8)}`;
    const event: CalendarEvent = {
      id: tempId,
      title: prediction.title,
      startDate: prediction.startDate,
      endDate: prediction.endDate,
      eventType: prediction.eventType,
      location: prediction.location,
      people: prediction.people ?? [],
      prediction,
      source,
    };
    setData((prev) => ({ ...prev, events: [...prev.events, event] }));

    if (authRef.current) {
      void tracked(api.createEvent(event)).then((result) => {
        if (!result.ok) {
          setSyncError(failureMessage(result, "일정을 서버에 저장하지 못했어요."));
          return;
        }
        const created = result.data;
        setData((prev) => ({
          ...prev,
          events: prev.events.map((e) => (e.id === tempId ? created : e)),
          transactions: prev.transactions.map((t) => (t.eventId === tempId ? { ...t, eventId: created.id } : t)),
        }));
        setSyncError(null);
      });
    }

    return event;
  }, [api, randomUUID]);

  const updateEvent = useCallback(
    (id: string, patch: UpdateEventPatch) => {
      const apply = (prev: AppData): AppData => ({
        ...prev,
        events: prev.events.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      });
      setData(apply);
      // setData에 넘긴 함수는 나중에 실행될 수 있어서, 서버에 보낼 값은 여기서 따로 계산한다
      dataRef.current = apply(dataRef.current);
      const target = dataRef.current.events.find((e) => e.id === id);

      if (authRef.current && target) {
        if (isServerId(id)) {
          void reportSync(api.updateEvent(id, target), "일정 수정이 서버에 반영되지 않았어요.");
        } else {
          void uploadAppData(dataRef.current);
        }
      }
    },
    [api, reportSync, uploadAppData],
  );

  const removeEvent = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      events: prev.events.filter((e) => e.id !== id),
      transactions: prev.transactions.map((t) => (t.eventId === id ? { ...t, eventId: undefined } : t)),
    }));

    if (authRef.current && isServerId(id)) {
      void reportSync(api.deleteEvent(id), "일정 삭제가 서버에 반영되지 않았어요.");
    }
  }, [api, reportSync]);

  const addTransaction = useCallback((input: NewTransactionInput) => {
    const tempId = `tx_${randomUUID().slice(0, 8)}`;
    const tx: Transaction = {
      id: tempId,
      ...input,
    };
    setData((prev) => ({ ...prev, transactions: [...prev.transactions, tx] }));

    if (authRef.current) {
      void tracked(api.createTransaction(input)).then((result) => {
        if (!result.ok) {
          setSyncError(failureMessage(result, "지출을 서버에 저장하지 못했어요."));
          return;
        }
        const created = result.data;
        setData((prev) => ({
          ...prev,
          transactions: prev.transactions.map((t) => (t.id === tempId ? created : t)),
        }));
        setSyncError(null);
      });
    }

    return tx;
  }, [api, randomUUID]);

  const updateTransaction = useCallback(
    (id: string, patch: UpdateTransactionPatch) => {
      const apply = (prev: AppData): AppData => ({
        ...prev,
        transactions: prev.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      });
      setData(apply);
      // setData에 넘긴 함수는 나중에 실행될 수 있어서, 서버에 보낼 값은 여기서 따로 계산한다
      dataRef.current = apply(dataRef.current);
      const target = dataRef.current.transactions.find((t) => t.id === id);

      if (authRef.current && target) {
        if (isServerId(id)) {
          void reportSync(api.updateTransaction(id, target), "지출 수정이 서버에 반영되지 않았어요.");
        } else {
          void uploadAppData(dataRef.current);
        }
      }
    },
    [api, reportSync, uploadAppData],
  );

  const removeTransaction = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
    }));

    if (authRef.current && isServerId(id)) {
      void reportSync(api.deleteTransaction(id), "지출 삭제가 서버에 반영되지 않았어요.");
    }
  }, [api, reportSync]);

  const importTransactions = useCallback(
    (inputs: NewTransactionInput[]) => {
      const created: Transaction[] = inputs.map((input) => ({
        id: `tx_${randomUUID().slice(0, 8)}`,
        ...input,
      }));
      if (created.length === 0) return 0;
      const next: AppData = { ...dataRef.current, transactions: [...dataRef.current.transactions, ...created] };
      setData(next);
      if (authRef.current) {
        void uploadAppData(next);
      }
      return created.length;
    },
    [randomUUID, uploadAppData],
  );

  const replaceAppData = useCallback(
    (next: AppData) => {
      setData(next);
      if (authRef.current) {
        void uploadAppData(next);
      }
    },
    [uploadAppData],
  );

  const setBudget = useCallback(
    (budget: number) => {
      setData((prev) => ({ ...prev, budget }));
      syncProfile({ budget });
    },
    [syncProfile],
  );

  const setMonthBudget = useCallback(
    (month: MonthKey, budget: number) => {
      const nextBudgets = { ...prefsRef.current.monthlyBudgets, [month]: Math.max(0, Math.round(budget)) };
      setMonthlyBudgets(nextBudgets);
      schedulePreferencesSync({ ...prefsRef.current, monthlyBudgets: nextBudgets });
    },
    [schedulePreferencesSync],
  );

  const clearMonthBudget = useCallback(
    (month: MonthKey) => {
      const nextBudgets = { ...prefsRef.current.monthlyBudgets };
      delete nextBudgets[month];
      setMonthlyBudgets(nextBudgets);
      schedulePreferencesSync({ ...prefsRef.current, monthlyBudgets: nextBudgets });
    },
    [schedulePreferencesSync],
  );

  const toggleExcludedCategory = useCallback(
    (category: Category) => {
      const prev = prefsRef.current.excludedCategories;
      const nextExcluded = prev.includes(category) ? prev.filter((c) => c !== category) : [...prev, category];
      setExcludedCategories(nextExcluded);
      schedulePreferencesSync({ ...prefsRef.current, excludedCategories: nextExcluded });
    },
    [schedulePreferencesSync],
  );

  const setUserName = useCallback(
    (userName: string) => {
      setData((prev) => ({ ...prev, userName }));
      syncProfile({ userName });
    },
    [syncProfile],
  );

  const addFixedExpense = useCallback(
    (input: NewFixedExpenseInput) => {
      const item: FixedExpense = { id: `fix_${randomUUID().slice(0, 8)}`, ...input };
      const nextFixed = [...prefsRef.current.fixedExpenses, item];
      setFixedExpenses(nextFixed);
      schedulePreferencesSync({ ...prefsRef.current, fixedExpenses: nextFixed });
      return item;
    },
    [randomUUID, schedulePreferencesSync],
  );

  const updateFixedExpense = useCallback(
    (id: string, patch: UpdateFixedExpensePatch) => {
      const nextFixed = prefsRef.current.fixedExpenses.map((item) => (item.id === id ? { ...item, ...patch } : item));
      setFixedExpenses(nextFixed);
      schedulePreferencesSync({ ...prefsRef.current, fixedExpenses: nextFixed });
    },
    [schedulePreferencesSync],
  );

  const removeFixedExpense = useCallback(
    (id: string) => {
      const nextFixed = prefsRef.current.fixedExpenses.filter((item) => item.id !== id);
      setFixedExpenses(nextFixed);
      schedulePreferencesSync({ ...prefsRef.current, fixedExpenses: nextFixed });
    },
    [schedulePreferencesSync],
  );

  const replaceFixedExpenses = useCallback(
    (items: FixedExpense[]) => {
      setFixedExpenses(items);
      schedulePreferencesSync({ ...prefsRef.current, fixedExpenses: items });
    },
    [schedulePreferencesSync],
  );

  const replaceBackupExtras = useCallback(
    (extras: UserPreferences) => {
      setFixedExpenses(extras.fixedExpenses);
      setMonthlyBudgets(extras.monthlyBudgets);
      setSavedGoals(extras.savedGoals);
      setExcludedCategories(extras.excludedCategories);
      void pushPreferences(extras);
    },
    [pushPreferences],
  );

  const saveMonthGoal = useCallback(
    (month: MonthKey, adjustments: Adjustments) => {
      const cleaned: Adjustments = {};
      for (const [cat, ratio] of Object.entries(adjustments)) {
        if (typeof ratio === "number" && ratio > 0) {
          cleaned[cat as keyof Adjustments] = ratio;
        }
      }
      const nextGoals = { ...prefsRef.current.savedGoals };
      if (Object.keys(cleaned).length === 0) {
        delete nextGoals[month];
      } else {
        nextGoals[month] = cleaned;
      }
      setSavedGoals(nextGoals);
      schedulePreferencesSync({ ...prefsRef.current, savedGoals: nextGoals });
    },
    [schedulePreferencesSync],
  );

  const clearMonthGoal = useCallback(
    (month: MonthKey) => {
      const nextGoals = { ...prefsRef.current.savedGoals };
      delete nextGoals[month];
      setSavedGoals(nextGoals);
      schedulePreferencesSync({ ...prefsRef.current, savedGoals: nextGoals });
    },
    [schedulePreferencesSync],
  );

  const emptyPrefs: UserPreferences = useMemo(
    () => ({ fixedExpenses: [], monthlyBudgets: {}, savedGoals: {}, excludedCategories: [] }),
    [],
  );

  const resetToMock = useCallback(() => {
    const next = createMockData(today);
    setData(next);
    setFixedExpenses([]);
    setSavedGoals({});
    setMonthlyBudgets({});
    setExcludedCategories([]);
    setOnboarded(true);
    if (authRef.current) {
      void uploadAppData(next);
      void pushPreferences(emptyPrefs);
    }
  }, [emptyPrefs, pushPreferences, today, uploadAppData]);

  const startFresh = useCallback(() => {
    const next: AppData = {
      userName: dataRef.current.userName || "나",
      budget: dataRef.current.budget || 1_200_000,
      transactions: [],
      events: [],
    };
    setData(next);
    setFixedExpenses([]);
    setSavedGoals({});
    setMonthlyBudgets({});
    setExcludedCategories([]);
    setOnboarded(true);
    if (authRef.current) {
      void uploadAppData(next);
      void pushPreferences(emptyPrefs);
    }
  }, [emptyPrefs, pushPreferences, uploadAppData]);

  const completeOnboarding = useCallback(
    (options: OnboardingOptions) => {
      setOnboarded(true);
      if (options.mode === "sample") {
        // 로그아웃으로 비운 기기에서는 보여줄 샘플이 없으니 새로 만든다
        const current = dataRef.current;
        if (!authRef.current && current.transactions.length === 0 && current.events.length === 0) {
          setData(createMockData(today));
        }
        return;
      }
      const imported: Transaction[] = (options.transactions ?? []).map((input) => ({
        id: `tx_${randomUUID().slice(0, 8)}`,
        ...input,
      }));
      const next: AppData = {
        userName: options.userName?.trim() || "나",
        budget: Math.max(0, Math.round(options.budget ?? 1_200_000)),
        transactions: imported,
        events: [],
      };
      setData(next);
      setFixedExpenses([]);
      setSavedGoals({});
      setMonthlyBudgets({});
      setExcludedCategories([]);
      if (authRef.current) {
        void uploadAppData(next);
        void pushPreferences(emptyPrefs);
      }
    },
    [emptyPrefs, pushPreferences, randomUUID, today, uploadAppData],
  );

  const reopenOnboarding = useCallback(() => {
    setOnboarded(false);
  }, []);

  const auth = useMemo<AuthState>(
    () => ({
      serverConfigured,
      authenticated,
      loading: authLoading,
      user,
      syncError,
      login,
      signup,
      logout,
      deleteAccount,
      uploadLocalDataToServer,
      pullFromServer,
    }),
    [
      serverConfigured,
      authenticated,
      authLoading,
      user,
      syncError,
      login,
      signup,
      logout,
      deleteAccount,
      uploadLocalDataToServer,
      pullFromServer,
    ],
  );

  const value = useMemo(
    () => ({
      data,
      today,
      fixedExpenses,
      savedGoals,
      monthlyBudgets,
      excludedCategories,
      onboarded,
      auth,
      addEvent,
      updateEvent,
      removeEvent,
      addTransaction,
      updateTransaction,
      removeTransaction,
      importTransactions,
      replaceAppData,
      setBudget,
      setMonthBudget,
      clearMonthBudget,
      toggleExcludedCategory,
      setUserName,
      addFixedExpense,
      updateFixedExpense,
      removeFixedExpense,
      replaceFixedExpenses,
      replaceBackupExtras,
      saveMonthGoal,
      clearMonthGoal,
      completeOnboarding,
      startFresh,
      reopenOnboarding,
      resetToMock,
    }),
    [
      data,
      today,
      fixedExpenses,
      savedGoals,
      monthlyBudgets,
      excludedCategories,
      onboarded,
      auth,
      addEvent,
      updateEvent,
      removeEvent,
      addTransaction,
      updateTransaction,
      removeTransaction,
      importTransactions,
      replaceAppData,
      setBudget,
      setMonthBudget,
      clearMonthBudget,
      toggleExcludedCategory,
      setUserName,
      addFixedExpense,
      updateFixedExpense,
      removeFixedExpense,
      replaceFixedExpenses,
      replaceBackupExtras,
      saveMonthGoal,
      clearMonthGoal,
      completeOnboarding,
      startFresh,
      reopenOnboarding,
      resetToMock,
    ],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error("useAppData는 AppDataProvider 안에서만 쓸 수 있어요");
  return ctx;
}

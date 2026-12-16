"use client";

// 앱 데이터(예산·거래·일정)를 브라우저 localStorage에 저장하고,
// 서버 계정에 로그인돼 있으면 Next BFF(/api/*)를 통해 Spring Boot DB와 동기화한다.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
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
import { createMockData } from "@planny/core/mock-data";
import { todayISO } from "@planny/core/date";
import { createEmptyPreferences, createSignedOutData, hasUnsavedChanges } from "@planny/core/session-reset";

const STORAGE_KEY = "calendar-ai:data:v1";
const FIXED_EXPENSES_KEY = "planny:fixed-expenses:v1";
const MONTHLY_GOALS_KEY = "planny:monthly-goals:v1";
const MONTHLY_BUDGETS_KEY = "planny:monthly-budgets:v1";
const EXCLUDED_CATEGORIES_KEY = "planny:excluded-categories:v1";
const ONBOARDED_KEY = "planny:onboarded:v1";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LOGOUT_UNSAVED_MESSAGE =
  "서버에 저장되지 않은 변경이 있어요. 로그아웃하면 이 기기에서 지워져요.\n그래도 로그아웃할까요?";

/** 서버에 보내는 중인 저장 요청 수. 로그아웃 때 아직 끝나지 않은 저장이 있는지 알려고 센다 */
const inflight = { count: 0 };

function trackedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  inflight.count += 1;
  return fetch(input, init).finally(() => {
    inflight.count -= 1;
  });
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

interface UserPreferencesPayload {
  fixedExpenses: FixedExpense[];
  monthlyBudgets: MonthlyBudgets;
  savedGoals: MonthlyGoals;
  excludedCategories: Category[];
}

export interface AuthUser {
  email: string;
  userName: string;
  budget: number;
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
  replaceBackupExtras: (extras: UserPreferencesPayload) => void;
  saveMonthGoal: (month: MonthKey, adjustments: Adjustments) => void;
  clearMonthGoal: (month: MonthKey) => void;
  completeOnboarding: (options: OnboardingOptions) => void;
  startFresh: () => void;
  reopenOnboarding: () => void;
  /** 저장된 데이터를 지우고 샘플 데이터로 다시 시작 */
  resetToMock: () => void;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

function loadOnboarded(): boolean {
  try {
    const flag = localStorage.getItem(ONBOARDED_KEY);
    if (flag === "1") return true;
    if (flag === "0") return false;
    // 이미 저장된 데이터가 있는 기존 사용자는 온보딩을 건너뛴다
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}

function loadData(today: ISODate): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as AppData;
  } catch {
    // 저장소를 못 쓰는 환경(시크릿 모드 등)이면 샘플 데이터로 시작
  }
  return createMockData(today);
}

function loadFixedExpenses(): FixedExpense[] {
  try {
    const raw = localStorage.getItem(FIXED_EXPENSES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as FixedExpense[];
    }
  } catch {
    // 무시
  }
  return [];
}

function loadMonthlyGoals(): MonthlyGoals {
  try {
    const raw = localStorage.getItem(MONTHLY_GOALS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as MonthlyGoals;
    }
  } catch {
    // 무시
  }
  return {};
}

function loadMonthlyBudgets(): MonthlyBudgets {
  try {
    const raw = localStorage.getItem(MONTHLY_BUDGETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed as MonthlyBudgets;
    }
  } catch {
    // 무시
  }
  return {};
}

function loadExcludedCategories(): Category[] {
  try {
    const raw = localStorage.getItem(EXCLUDED_CATEGORIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as Category[];
    }
  } catch {
    // 무시
  }
  return [];
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as {
      detail?: string;
      errors?: { field?: string; message?: string }[];
    };
    if (json.errors && json.errors.length > 0 && json.errors[0].message) {
      return json.errors[0].message;
    }
    if (json.detail) return json.detail;
  } catch {
    // 무시
  }
  return fallback;
}

function toEventBody(event: Omit<CalendarEvent, "id">) {
  return {
    title: event.title,
    startDate: event.startDate,
    endDate: event.endDate,
    eventType: event.eventType,
    location: event.location,
    people: event.people ?? [],
    prediction: event.prediction,
    source: event.source,
  };
}

function toTransactionBody(tx: Omit<Transaction, "id">) {
  return {
    date: tx.date,
    amount: tx.amount,
    category: tx.category,
    merchant: tx.merchant,
    eventId: tx.eventId && UUID_PATTERN.test(tx.eventId) ? tx.eventId : null,
  };
}

const noopSubscribe = () => () => {};

/** 서버 렌더링 중엔 false, 브라우저에 마운트된 뒤엔 true */
export function useIsClient() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/**
 * localStorage와 오늘 날짜는 브라우저에서만 알 수 있어서, 데이터는 브라우저에서만 만든다.
 * 서버에서는 children만 그리고, 데이터가 필요한 화면은 <ClientOnly>로 감싸서 브라우저에서만 그린다.
 */
export function AppDataProvider({ children }: { children: ReactNode }) {
  const isClient = useIsClient();
  if (!isClient) return <>{children}</>;
  return <ClientAppDataProvider>{children}</ClientAppDataProvider>;
}

function ClientAppDataProvider({ children }: { children: ReactNode }) {
  const [today] = useState(() => todayISO());
  const [data, setData] = useState<AppData>(() => loadData(today));
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>(() => loadFixedExpenses());
  const [savedGoals, setSavedGoals] = useState<MonthlyGoals>(() => loadMonthlyGoals());
  const [monthlyBudgets, setMonthlyBudgets] = useState<MonthlyBudgets>(() => loadMonthlyBudgets());
  const [excludedCategories, setExcludedCategories] = useState<Category[]>(() => loadExcludedCategories());
  const [onboarded, setOnboarded] = useState<boolean>(() => loadOnboarded());

  const [serverConfigured, setServerConfigured] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const prefsRef = useRef<UserPreferencesPayload>({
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // 저장 실패는 무시 (화면은 계속 동작)
    }
  }, [data]);

  useEffect(() => {
    try {
      localStorage.setItem(FIXED_EXPENSES_KEY, JSON.stringify(fixedExpenses));
    } catch {
      // 무시
    }
  }, [fixedExpenses]);

  useEffect(() => {
    try {
      localStorage.setItem(MONTHLY_GOALS_KEY, JSON.stringify(savedGoals));
    } catch {
      // 무시
    }
  }, [savedGoals]);

  useEffect(() => {
    try {
      localStorage.setItem(MONTHLY_BUDGETS_KEY, JSON.stringify(monthlyBudgets));
    } catch {
      // 무시
    }
  }, [monthlyBudgets]);

  useEffect(() => {
    try {
      localStorage.setItem(EXCLUDED_CATEGORIES_KEY, JSON.stringify(excludedCategories));
    } catch {
      // 무시
    }
  }, [excludedCategories]);

  useEffect(() => {
    try {
      localStorage.setItem(ONBOARDED_KEY, onboarded ? "1" : "0");
    } catch {
      // 무시
    }
  }, [onboarded]);

  const pushPreferences = useCallback(async (payload: UserPreferencesPayload): Promise<boolean> => {
    if (!authRef.current) return true;
    const epoch = epochRef.current;
    try {
      const res = await trackedFetch("/api/me/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (epoch !== epochRef.current) return true;
      if (!res.ok) {
        setSyncError("보조 설정을 서버에 저장하지 못했어요.");
        return false;
      }
      return true;
    } catch {
      if (epoch === epochRef.current) setSyncError("보조 설정을 서버에 저장하지 못했어요.");
      return false;
    }
  }, []);

  const schedulePreferencesSync = useCallback(
    (next: UserPreferencesPayload) => {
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
    const stale: AuthActionResult = { ok: false, error: "로그아웃돼서 서버 데이터를 불러오지 않았어요." };
    try {
      const [appRes, prefsRes] = await Promise.all([
        fetch("/api/app-data", { cache: "no-store" }),
        fetch("/api/me/preferences", { cache: "no-store" }).catch(() => null),
      ]);
      if (epoch !== epochRef.current) return stale;
      if (!appRes.ok) {
        const msg = await readErrorMessage(appRes, "서버 데이터를 불러오지 못했어요.");
        setSyncError(msg);
        return { ok: false, error: msg };
      }
      const serverData = (await appRes.json()) as AppData;
      const prefs =
        prefsRes && prefsRes.ok ? ((await prefsRes.json()) as Partial<UserPreferencesPayload>) : null;
      // 본문을 읽는 동안 로그아웃됐다면 지운 데이터를 되살리지 않는다
      if (epoch !== epochRef.current) return stale;
      setData(serverData);
      if (prefs) {
        setFixedExpenses(Array.isArray(prefs.fixedExpenses) ? prefs.fixedExpenses : []);
        setMonthlyBudgets(prefs.monthlyBudgets && typeof prefs.monthlyBudgets === "object" ? prefs.monthlyBudgets : {});
        setSavedGoals(prefs.savedGoals && typeof prefs.savedGoals === "object" ? prefs.savedGoals : {});
        setExcludedCategories(Array.isArray(prefs.excludedCategories) ? prefs.excludedCategories : []);
      }
      setSyncError(null);
      return { ok: true };
    } catch {
      if (epoch !== epochRef.current) return stale;
      const msg = "서버와 연결하지 못했어요.";
      setSyncError(msg);
      return { ok: false, error: msg };
    }
  }, []);

  const uploadAppData = useCallback(async (payload: AppData): Promise<AuthActionResult> => {
    const epoch = epochRef.current;
    const stale: AuthActionResult = { ok: false, error: "로그아웃돼서 서버에 올리지 않았어요." };
    try {
      const res = await trackedFetch("/api/app-data", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (epoch !== epochRef.current) return stale;
      if (!res.ok) {
        const msg = await readErrorMessage(res, "서버에 데이터를 올리지 못했어요.");
        setSyncError(msg);
        return { ok: false, error: msg };
      }
      const synced = (await res.json()) as AppData;
      if (epoch !== epochRef.current) return stale;
      setData(synced);
      setSyncError(null);
      return { ok: true };
    } catch {
      if (epoch !== epochRef.current) return stale;
      const msg = "서버와 연결하지 못했어요.";
      setSyncError(msg);
      return { ok: false, error: msg };
    }
  }, []);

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
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (res) => ({
        ok: res.ok,
        session: (await res.json()) as { serverConfigured: boolean; authenticated: boolean; user: AuthUser | null },
      }))
      .then(async ({ ok, session }) => {
        if (!active || epoch !== epochRef.current) return;
        setServerConfigured(Boolean(session.serverConfigured));
        if (!ok) {
          // 서버가 잠깐 응답하지 않은 것이지 로그아웃된 게 아니다. 자동으로 다시 불러오면 그사이 기기에서 바꾼 내용을 덮어써서 안내만 한다
          setSyncError("서버가 응답하지 않아 로그인 상태를 확인하지 못했어요. 잠시 뒤 새로고침해 주세요.");
          return;
        }
        setAuthenticated(session.authenticated);
        setUser(session.user);
        if (session.authenticated) {
          await pullFromServer();
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pullFromServer]);

  const login = useCallback(
    async (email: string, password: string, uploadLocal: boolean): Promise<AuthActionResult> => {
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        if (!res.ok) {
          return { ok: false, error: await readErrorMessage(res, "로그인에 실패했어요.") };
        }
        const payload = (await res.json()) as { authenticated: boolean; user: AuthUser | null };
        setAuthenticated(true);
        authRef.current = true;
        setUser(payload.user);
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
      } catch {
        return { ok: false, error: "서버에 연결할 수 없어요." };
      }
    },
    [pullFromServer, pushPreferences, uploadAppData],
  );

  const signup = useCallback(
    async (
      email: string,
      password: string,
      userName: string | undefined,
      uploadLocal: boolean,
    ): Promise<AuthActionResult> => {
      try {
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password, userName: userName?.trim() || null }),
        });
        if (!res.ok) {
          return { ok: false, error: await readErrorMessage(res, "회원가입에 실패했어요.") };
        }
        const payload = (await res.json()) as { authenticated: boolean; user: AuthUser | null };
        setAuthenticated(true);
        authRef.current = true;
        setUser(payload.user);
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
      } catch {
        return { ok: false, error: "서버에 연결할 수 없어요." };
      }
    },
    [pullFromServer, pushPreferences, uploadAppData],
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
    if (unsaved && !window.confirm(LOGOUT_UNSAVED_MESSAGE)) {
      return { ok: false, error: "로그아웃을 취소했어요." };
    }

    // 쿠키가 안 지워졌는데 데이터만 지우면 새로고침 때 빈 데이터로 다시 로그인되니, 실패하면 아무것도 바꾸지 않는다
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("logout failed");
    } catch {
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
  }, [cancelScheduledSaves, endSession]);

  const deleteAccount = useCallback(async (): Promise<AuthActionResult> => {
    try {
      const res = await fetch("/api/me", { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        return { ok: false, error: await readErrorMessage(res, "계정 탈퇴를 처리하지 못했어요.") };
      }
      // 탈퇴하면 이 기기의 데이터가 유일한 사본이라 지우지 않는다
      endSession();
      return { ok: true };
    } catch {
      return { ok: false, error: "서버에 연결할 수 없어요." };
    }
  }, [endSession]);

  const syncProfile = useCallback((patch: { userName?: string; budget?: number }) => {
    if (!authRef.current) return;
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    const send = async (): Promise<boolean> => {
      const epoch = epochRef.current;
      try {
        const res = await trackedFetch("/api/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          const updated = (await res.json()) as AuthUser;
          if (epoch !== epochRef.current) return true;
          setUser(updated);
          setSyncError(null);
          return true;
        }
        const message = await readErrorMessage(res, "프로필 저장에 실패했어요.");
        if (epoch === epochRef.current) setSyncError(message);
        return false;
      } catch {
        if (epoch === epochRef.current) setSyncError("서버와 동기화하지 못했어요.");
        return false;
      }
    };
    profileFlushRef.current = send;
    profileTimerRef.current = setTimeout(() => {
      profileTimerRef.current = null;
      profileFlushRef.current = null;
      void send();
    }, 350);
  }, []);

  const addEvent = useCallback((prediction: EventPrediction, source: PredictionSource) => {
    const tempId = `evt_${crypto.randomUUID().slice(0, 8)}`;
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
      trackedFetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toEventBody(event)),
      })
        .then(async (res) => {
          if (!res.ok) {
            setSyncError(await readErrorMessage(res, "일정을 서버에 저장하지 못했어요."));
            return;
          }
          const created = (await res.json()) as CalendarEvent;
          setData((prev) => ({
            ...prev,
            events: prev.events.map((e) => (e.id === tempId ? created : e)),
            transactions: prev.transactions.map((t) => (t.eventId === tempId ? { ...t, eventId: created.id } : t)),
          }));
          setSyncError(null);
        })
        .catch(() => setSyncError("일정을 서버에 저장하지 못했어요."));
    }

    return event;
  }, []);

  const updateEvent = useCallback(
    (id: string, patch: UpdateEventPatch) => {
      let updatedEvent: CalendarEvent | null = null;
      setData((prev) => {
        const events = prev.events.map((e) => {
          if (e.id !== id) return e;
          updatedEvent = { ...e, ...patch };
          return updatedEvent;
        });
        return { ...prev, events };
      });

      if (authRef.current && updatedEvent) {
        const target = updatedEvent as CalendarEvent;
        if (UUID_PATTERN.test(id)) {
          trackedFetch(`/api/events/${encodeURIComponent(id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(toEventBody(target)),
          })
            .then(async (res) => {
              if (!res.ok) setSyncError(await readErrorMessage(res, "일정 수정이 서버에 반영되지 않았어요."));
              else setSyncError(null);
            })
            .catch(() => setSyncError("일정 수정이 서버에 반영되지 않았어요."));
        } else {
          void uploadAppData({ ...dataRef.current, events: dataRef.current.events.map((e) => (e.id === id ? target : e)) });
        }
      }
    },
    [uploadAppData],
  );

  const removeEvent = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      events: prev.events.filter((e) => e.id !== id),
      transactions: prev.transactions.map((t) => (t.eventId === id ? { ...t, eventId: undefined } : t)),
    }));

    if (authRef.current && UUID_PATTERN.test(id)) {
      trackedFetch(`/api/events/${encodeURIComponent(id)}`, { method: "DELETE" })
        .then(async (res) => {
          if (!res.ok && res.status !== 404) {
            setSyncError(await readErrorMessage(res, "일정 삭제가 서버에 반영되지 않았어요."));
          } else {
            setSyncError(null);
          }
        })
        .catch(() => setSyncError("일정 삭제가 서버에 반영되지 않았어요."));
    }
  }, []);

  const addTransaction = useCallback((input: NewTransactionInput) => {
    const tempId = `tx_${crypto.randomUUID().slice(0, 8)}`;
    const tx: Transaction = {
      id: tempId,
      ...input,
    };
    setData((prev) => ({ ...prev, transactions: [...prev.transactions, tx] }));

    if (authRef.current) {
      trackedFetch("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toTransactionBody(input)),
      })
        .then(async (res) => {
          if (!res.ok) {
            setSyncError(await readErrorMessage(res, "지출을 서버에 저장하지 못했어요."));
            return;
          }
          const created = (await res.json()) as Transaction;
          setData((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) => (t.id === tempId ? created : t)),
          }));
          setSyncError(null);
        })
        .catch(() => setSyncError("지출을 서버에 저장하지 못했어요."));
    }

    return tx;
  }, []);

  const updateTransaction = useCallback(
    (id: string, patch: UpdateTransactionPatch) => {
      let updatedTx: Transaction | null = null;
      setData((prev) => {
        const transactions = prev.transactions.map((t) => {
          if (t.id !== id) return t;
          updatedTx = { ...t, ...patch };
          return updatedTx;
        });
        return { ...prev, transactions };
      });

      if (authRef.current && updatedTx) {
        const target = updatedTx as Transaction;
        if (UUID_PATTERN.test(id)) {
          trackedFetch(`/api/transactions/${encodeURIComponent(id)}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(toTransactionBody(target)),
          })
            .then(async (res) => {
              if (!res.ok) setSyncError(await readErrorMessage(res, "지출 수정이 서버에 반영되지 않았어요."));
              else setSyncError(null);
            })
            .catch(() => setSyncError("지출 수정이 서버에 반영되지 않았어요."));
        } else {
          void uploadAppData({
            ...dataRef.current,
            transactions: dataRef.current.transactions.map((t) => (t.id === id ? target : t)),
          });
        }
      }
    },
    [uploadAppData],
  );

  const removeTransaction = useCallback((id: string) => {
    setData((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
    }));

    if (authRef.current && UUID_PATTERN.test(id)) {
      trackedFetch(`/api/transactions/${encodeURIComponent(id)}`, { method: "DELETE" })
        .then(async (res) => {
          if (!res.ok && res.status !== 404) {
            setSyncError(await readErrorMessage(res, "지출 삭제가 서버에 반영되지 않았어요."));
          } else {
            setSyncError(null);
          }
        })
        .catch(() => setSyncError("지출 삭제가 서버에 반영되지 않았어요."));
    }
  }, []);

  const importTransactions = useCallback(
    (inputs: NewTransactionInput[]) => {
      const created: Transaction[] = inputs.map((input) => ({
        id: `tx_${crypto.randomUUID().slice(0, 8)}`,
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
    [uploadAppData],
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
      const item: FixedExpense = { id: `fix_${crypto.randomUUID().slice(0, 8)}`, ...input };
      const nextFixed = [...prefsRef.current.fixedExpenses, item];
      setFixedExpenses(nextFixed);
      schedulePreferencesSync({ ...prefsRef.current, fixedExpenses: nextFixed });
      return item;
    },
    [schedulePreferencesSync],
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
    (extras: UserPreferencesPayload) => {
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

  const emptyPrefs: UserPreferencesPayload = useMemo(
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
        id: `tx_${crypto.randomUUID().slice(0, 8)}`,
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
    [emptyPrefs, pushPreferences, today, uploadAppData],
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

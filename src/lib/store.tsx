"use client";

// 앱 데이터(예산·거래·일정)를 기기에 저장하고, 로그인돼 있으면 서버와 동기화한다.
// 저장, 통신, 확인창, 시각·포그라운드 감지의 실제 방법은 platform으로 받는다. 웹 구현은 web/ 폴더에 있다.
// 서버에 보내지 못한 변경은 기기의 동기화 큐(planny:sync-queue:v1)에 모아 두고,
// 앱 재시작·포그라운드 복귀·네트워크 복구 시 순서대로 다시 보낸다.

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
import type { ApiFailure, AppPlatform, AuthUser, KeyValueStorage, UserPreferences } from "@planny/core/platform";
import { normalizeDailyBaseline, type DailyBaseline } from "@planny/core/daily-baseline";
import { isServerId } from "@planny/core/server-payload";
import { createMockData } from "@planny/core/mock-data";
import { todayISO } from "@planny/core/date";
import { createEmptyPreferences, createSignedOutData, hasUnsavedChanges } from "@planny/core/session-reset";
import {
  enqueueSyncOp,
  isRetryableSyncFailure,
  nextMidnightDelayMs,
  parseSyncQueue,
  rewriteTempIdInQueue,
  serializeSyncQueue,
  type ProfilePatch,
  type SyncOp,
} from "@planny/core/sync-queue";

const STORAGE_KEY = "calendar-ai:data:v1";
const FIXED_EXPENSES_KEY = "planny:fixed-expenses:v1";
const MONTHLY_GOALS_KEY = "planny:monthly-goals:v1";
const MONTHLY_BUDGETS_KEY = "planny:monthly-budgets:v1";
const EXCLUDED_CATEGORIES_KEY = "planny:excluded-categories:v1";
const DAILY_BASELINE_KEY = "planny:daily-baseline:v1";
const ONBOARDED_KEY = "planny:onboarded:v1";
const SYNC_QUEUE_KEY = "planny:sync-queue:v1";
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

/** 대기열 항목의 실행 실패 시 사용자에게 보여줄 기본 오류 문구 */
function opErrorFallback(op: SyncOp): string {
  switch (op.kind) {
    case "create-event":
      return "일정을 서버에 저장하지 못했어요.";
    case "update-event":
      return "일정 수정이 서버에 반영되지 않았어요.";
    case "delete-event":
      return "일정 삭제가 서버에 반영되지 않았어요.";
    case "create-transaction":
      return "지출을 서버에 저장하지 못했어요.";
    case "update-transaction":
      return "지출 수정이 서버에 반영되지 않았어요.";
    case "delete-transaction":
      return "지출 삭제가 서버에 반영되지 않았어요.";
    case "update-profile":
      return "프로필 저장에 실패했어요.";
    case "save-preferences":
      return "보조 설정을 서버에 저장하지 못했어요.";
    case "replace-app-data":
      return "서버에 데이터를 올리지 못했어요.";
  }
}

/** 같은 항목에 대한 대기열 충돌 여부를 판별하는 키 */
function opEntityKey(op: SyncOp): string {
  switch (op.kind) {
    case "create-event":
      return `event:${op.tempId}`;
    case "update-event":
    case "delete-event":
      return `event:${op.id}`;
    case "create-transaction":
      return `tx:${op.tempId}`;
    case "update-transaction":
    case "delete-transaction":
      return `tx:${op.id}`;
    case "update-profile":
      return "profile";
    case "save-preferences":
      return "preferences";
    case "replace-app-data":
      return "app-data";
  }
}

interface QueuedEntry {
  seq: number;
  op: SyncOp;
  /** 현재 연결에서 한 번 실패해 다음 복구·재시도를 기다리는 중인지 (저장소에는 op만 저장) */
  deferred: boolean;
}

export type NewTransactionInput = Omit<Transaction, "id">;
export type UpdateTransactionPatch = Partial<Omit<Transaction, "id">>;
export type UpdateEventPatch = Partial<Omit<CalendarEvent, "id">>;
export type NewFixedExpenseInput = Omit<FixedExpense, "id">;
export type UpdateFixedExpensePatch = Partial<Omit<FixedExpense, "id">>;

export interface OnboardingOptions {
  /**
   * - "sample": 샘플 데이터로 둘러보기
   * - "fresh": 새 빈 상자로 시작 (비로그인 첫 시작 전용; 로그인 중에는 기존 서버 데이터 보호를 위해 update로 처리)
   * - "update": 기존 거래·일정·설정은 그대로 두고 이름·예산·생활비 시작값·첫 일정만 반영
   */
  mode: "sample" | "fresh" | "update";
  userName?: string;
  budget?: number;
  transactions?: NewTransactionInput[];
  dailyBaseline?: DailyBaseline;
  firstEvent?: {
    prediction: EventPrediction;
    source: PredictionSource;
  } | null;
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
  pendingSyncCount: number;
  login: (email: string, password: string, uploadLocal: boolean) => Promise<AuthActionResult>;
  signup: (email: string, password: string, userName: string | undefined, uploadLocal: boolean) => Promise<AuthActionResult>;
  logout: () => Promise<AuthActionResult>;
  deleteAccount: () => Promise<AuthActionResult>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthActionResult>;
  uploadLocalDataToServer: () => Promise<AuthActionResult>;
  pullFromServer: () => Promise<AuthActionResult>;
  retrySync: () => Promise<AuthActionResult>;
}

interface AppDataContextValue {
  data: AppData;
  today: ISODate;
  fixedExpenses: FixedExpense[];
  savedGoals: MonthlyGoals;
  monthlyBudgets: MonthlyBudgets;
  excludedCategories: Category[];
  dailyBaseline: DailyBaseline;
  onboarded: boolean;
  /** 설정의 '처음 안내 다시 보기' 등으로 이미 쓰던 사용자가 다시 열었는지 */
  onboardingReopened: boolean;
  auth: AuthState;
  addEvent: (prediction: EventPrediction, source: PredictionSource) => CalendarEvent;
  /** id로 일정을 찾는다. 서버에 저장되면서 id가 바뀐 일정은 addEvent가 돌려준 임시 id로도 찾는다 */
  findEvent: (id: string) => CalendarEvent | undefined;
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
  setDailyBaseline: (baseline: DailyBaseline) => void;
  setUserName: (name: string) => void;
  addFixedExpense: (input: NewFixedExpenseInput) => FixedExpense;
  updateFixedExpense: (id: string, patch: UpdateFixedExpensePatch) => void;
  removeFixedExpense: (id: string) => void;
  replaceFixedExpenses: (items: FixedExpense[]) => void;
  replaceBackupExtras: (extras: UserPreferences) => void;
  saveMonthGoal: (month: MonthKey, adjustments: Adjustments) => void;
  clearMonthGoal: (month: MonthKey) => void;
  completeOnboarding: (options: OnboardingOptions) => void;
  dismissOnboarding: () => void;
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

let nextQueueSeq = 1;
const makeEntry = (op: SyncOp, deferred = false): QueuedEntry => ({ seq: nextQueueSeq++, op, deferred });

function loadSyncQueue(storage: KeyValueStorage): QueuedEntry[] {
  try {
    return parseSyncQueue(storage.getItem(SYNC_QUEUE_KEY)).map((op) => makeEntry(op, false));
  } catch {
    return [];
  }
}

function loadDailyBaseline(storage: KeyValueStorage): DailyBaseline {
  try {
    const raw = storage.getItem(DAILY_BASELINE_KEY);
    if (raw) return normalizeDailyBaseline(JSON.parse(raw));
  } catch {
    // 무시
  }
  return {};
}

/** platform은 앱이 떠 있는 동안 바뀌지 않는 값이어야 한다. 바뀌면 세션 확인부터 다시 한다 */
export function AppDataStoreProvider({ platform, children }: { platform: AppPlatform; children?: ReactNode }) {
  const { storage, api, confirm, randomUUID, now: platformNow, subscribeForeground } = platform;
  const getNow = useCallback(() => (platformNow ? platformNow() : new Date()), [platformNow]);

  const [today, setToday] = useState<ISODate>(() => todayISO(getNow()));
  const [data, setData] = useState<AppData>(() => loadData(storage, today));
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>(() => loadFixedExpenses(storage));
  const [savedGoals, setSavedGoals] = useState<MonthlyGoals>(() => loadMonthlyGoals(storage));
  const [monthlyBudgets, setMonthlyBudgets] = useState<MonthlyBudgets>(() => loadMonthlyBudgets(storage));
  const [excludedCategories, setExcludedCategories] = useState<Category[]>(() => loadExcludedCategories(storage));
  const [dailyBaseline, setDailyBaselineState] = useState<DailyBaseline>(() => loadDailyBaseline(storage));
  // 서버에 저장된 일정의 임시 id → 서버 id
  const [savedEventIds, setSavedEventIds] = useState<Record<string, string>>({});
  const [onboarded, setOnboarded] = useState<boolean>(() => loadOnboarded(storage));
  const [onboardingReopened, setOnboardingReopened] = useState(false);

  const [serverConfigured, setServerConfigured] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [initialQueue] = useState<QueuedEntry[]>(() => loadSyncQueue(storage));
  const queueRef = useRef<QueuedEntry[]>(initialQueue);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(initialQueue.length);
  // 현재 서버로 보내는 중인 대기열 항목의 seq. 진행 중인 생성 요청을 새 수정과 합치지 않기 위해 추적한다
  const inFlightSeqRef = useRef<number | null>(null);
  // 동시에 두 개의 큐 처리 루프가 돌아 중복 요청이 나가지 않도록 단일 락을 둔다
  const flushLockRef = useRef<Promise<boolean> | null>(null);

  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  const prefsRef = useRef<UserPreferences>({
    fixedExpenses,
    monthlyBudgets,
    savedGoals,
    excludedCategories,
    dailyBaseline,
  });
  useEffect(() => {
    prefsRef.current = { fixedExpenses, monthlyBudgets, savedGoals, excludedCategories, dailyBaseline };
  }, [fixedExpenses, monthlyBudgets, savedGoals, excludedCategories, dailyBaseline]);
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
  // 0.35초 안에 이름과 예산을 연달아 바꿔도 둘 다 서버에 가도록 패치를 합쳐 둔다
  const pendingProfilePatchRef = useRef<ProfilePatch>({});
  // 예약된 저장을 타이머를 기다리지 않고 바로 보내는 함수. 로그아웃 때 쓴다
  const profileFlushRef = useRef<(() => Promise<boolean>) | null>(null);
  const prefsFlushRef = useRef<(() => Promise<boolean>) | null>(null);

  const persistQueue = useCallback(
    (entries: QueuedEntry[]) => {
      queueRef.current = entries;
      setPendingSyncCount(entries.length);
      try {
        storage.setItem(SYNC_QUEUE_KEY, serializeSyncQueue(entries.map((e) => e.op)));
      } catch {
        // 저장소를 못 쓰는 환경이면 메모리 대기열로만 유지
      }
    },
    [storage],
  );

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
      storage.setItem(DAILY_BASELINE_KEY, JSON.stringify(dailyBaseline));
    } catch {
      // 무시
    }
  }, [storage, dailyBaseline]);

  useEffect(() => {
    try {
      storage.setItem(ONBOARDED_KEY, onboarded ? "1" : "0");
    } catch {
      // 무시
    }
  }, [storage, onboarded]);

  const refreshToday = useCallback(() => {
    const current = todayISO(getNow());
    setToday((prev) => (prev === current ? prev : current));
  }, [getNow]);

  // 앱이 켜진 채 자정을 넘기면 '오늘'을 자동으로 다음 날로 바꾼다
  useEffect(() => {
    const delay = nextMidnightDelayMs(getNow());
    const timer = setTimeout(() => {
      refreshToday();
    }, delay);
    const unref = (timer as unknown as { unref?: () => void } | null)?.unref;
    if (typeof unref === "function") {
      unref.call(timer);
    }
    return () => clearTimeout(timer);
  }, [today, getNow, refreshToday]);

  /** 대기열에서 지금 보낼 수 있는 가장 앞 항목을 찾는다 */
  const pickNextReadyIndex = useCallback((entries: QueuedEntry[]): number => {
    const blockedKeys = new Set<string>();
    const deferredEventTempIds = new Set<string>();
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const key = opEntityKey(entry.op);
      if (entry.deferred) {
        blockedKeys.add(key);
        if (entry.op.kind === "create-event") deferredEventTempIds.add(entry.op.tempId);
        continue;
      }
      // 같은 항목의 앞선 작업이 실패해 보류 중이면 순서를 지키기 위해 같이 기다린다
      if (blockedKeys.has(key)) continue;
      // 아직 서버에 올라가지 않은 임시 일정에 연결된 지출은 그 일정이 올라갈 때까지 기다린다
      if (
        (entry.op.kind === "create-transaction" || entry.op.kind === "update-transaction") &&
        entry.op.tx.eventId &&
        deferredEventTempIds.has(entry.op.tx.eventId)
      ) {
        continue;
      }
      return i;
    }
    return -1;
  }, []);

  /** 단일 대기열 작업을 서버로 실행하고, 성공 시 임시 id 치환과 상태 갱신을 반영한다 */
  const executeOp = useCallback(
    async (op: SyncOp, epoch: number): Promise<{ ok: true } | { ok: false; failure: ApiFailure }> => {
      const stale = () => epoch !== epochRef.current;

      switch (op.kind) {
        case "create-event": {
          const result = await tracked(api.createEvent(op.event));
          if (!result.ok) return { ok: false, failure: result };
          if (!stale()) {
            const created = result.data;
            const apply = (prev: AppData): AppData => ({
              ...prev,
              events: prev.events.map((e) => (e.id === op.tempId ? created : e)),
              transactions: prev.transactions.map((t) => (t.eventId === op.tempId ? { ...t, eventId: created.id } : t)),
            });
            dataRef.current = apply(dataRef.current);
            setData(apply);
            // 임시 id로 이미 열어 둔 상세 화면이나 링크가 일정을 계속 찾을 수 있게 기억한다
            setSavedEventIds((prev) => ({ ...prev, [op.tempId]: created.id }));
            // 남은 대기열에 이 임시 id를 쓰는 수정·삭제·연결 지출이 있으면 확정된 서버 id로 바꾼다
            const rewritten = rewriteTempIdInQueue(
              queueRef.current.map((e) => e.op),
              "event",
              op.tempId,
              created.id,
            );
            persistQueue(
              queueRef.current.map((entry, idx) => ({
                seq: entry.seq,
                op: rewritten[idx] ?? entry.op,
                deferred: entry.deferred,
              })),
            );
          }
          return { ok: true };
        }

        case "update-event": {
          const result = await tracked(api.updateEvent(op.id, op.event));
          // 다른 기기에서 이미 삭제된 항목(404)이면 대기열을 막지 않고 정리한다
          if (!result.ok && !(result.reason === "http" && result.status === 404)) {
            return { ok: false, failure: result };
          }
          return { ok: true };
        }

        case "delete-event": {
          const result = await tracked(api.deleteEvent(op.id));
          if (!result.ok) return { ok: false, failure: result };
          return { ok: true };
        }

        case "create-transaction": {
          const result = await tracked(api.createTransaction(op.tx));
          if (!result.ok) return { ok: false, failure: result };
          if (!stale()) {
            const created = result.data;
            const apply = (prev: AppData): AppData => ({
              ...prev,
              transactions: prev.transactions.map((t) => (t.id === op.tempId ? created : t)),
            });
            dataRef.current = apply(dataRef.current);
            setData(apply);
            const rewritten = rewriteTempIdInQueue(
              queueRef.current.map((e) => e.op),
              "transaction",
              op.tempId,
              created.id,
            );
            persistQueue(
              queueRef.current.map((entry, idx) => ({
                seq: entry.seq,
                op: rewritten[idx] ?? entry.op,
                deferred: entry.deferred,
              })),
            );
          }
          return { ok: true };
        }

        case "update-transaction": {
          const result = await tracked(api.updateTransaction(op.id, op.tx));
          if (!result.ok && !(result.reason === "http" && result.status === 404)) {
            return { ok: false, failure: result };
          }
          return { ok: true };
        }

        case "delete-transaction": {
          const result = await tracked(api.deleteTransaction(op.id));
          if (!result.ok) return { ok: false, failure: result };
          return { ok: true };
        }

        case "update-profile": {
          const result = await tracked(api.updateProfile(op.patch));
          if (!result.ok) return { ok: false, failure: result };
          if (!stale()) setUser(result.data);
          return { ok: true };
        }

        case "save-preferences": {
          const result = await tracked(api.savePreferences(op.preferences));
          if (!result.ok) return { ok: false, failure: result };
          return { ok: true };
        }

        case "replace-app-data": {
          const result = await tracked(api.replaceAppData(op.data));
          if (!result.ok) return { ok: false, failure: result };
          if (!stale()) {
            dataRef.current = result.data;
            setData(result.data);
          }
          return { ok: true };
        }
      }
    },
    [api, persistQueue],
  );

  /** 대기열을 순서대로 비운다. retryDeferred=true면 이전에 실패해 보류해 둔 항목도 모두 다시 시도한다 */
  const flushQueue = useCallback(
    async (options: { retryDeferred?: boolean } = {}): Promise<boolean> => {
      if (!authRef.current) return queueRef.current.length === 0;
      if (options.retryDeferred && queueRef.current.some((e) => e.deferred)) {
        persistQueue(queueRef.current.map((e) => ({ ...e, deferred: false })));
      }
      if (flushLockRef.current) {
        await flushLockRef.current;
        // 락을 기다리는 동안 새 항목이나 재시도 요청이 들어왔으면 한 번 더 확인한다
        if (options.retryDeferred && queueRef.current.some((e) => e.deferred)) {
          persistQueue(queueRef.current.map((e) => ({ ...e, deferred: false })));
        }
        if (pickNextReadyIndex(queueRef.current) === -1) {
          return queueRef.current.length === 0;
        }
      }

      const epoch = epochRef.current;
      const run = (async (): Promise<boolean> => {
        while (authRef.current && epoch === epochRef.current) {
          const idx = pickNextReadyIndex(queueRef.current);
          if (idx === -1) break;

          const entry = queueRef.current[idx];
          inFlightSeqRef.current = entry.seq;
          const outcome = await executeOp(entry.op, epoch);
          inFlightSeqRef.current = null;

          if (epoch !== epochRef.current) return false;

          const currentIdx = queueRef.current.findIndex((e) => e.seq === entry.seq);
          if (outcome.ok) {
            if (currentIdx !== -1) {
              const next = [...queueRef.current];
              next.splice(currentIdx, 1);
              persistQueue(next);
            }
            setSyncError(null);
          } else {
            const msg = failureMessage(
              outcome.failure,
              opErrorFallback(entry.op),
              entry.op.kind === "replace-app-data"
                ? "서버와 연결하지 못했어요."
                : entry.op.kind === "update-profile"
                  ? "서버와 동기화하지 못했어요."
                  : opErrorFallback(entry.op),
            );
            setSyncError(msg);
            if (isRetryableSyncFailure(outcome.failure)) {
              // 일시적 오류는 대기열에 남겨 두되 현재 패스에서는 보류(deferred) 표시해 무한 루프를 막는다
              if (currentIdx !== -1) {
                const next = [...queueRef.current];
                next[currentIdx] = { ...queueRef.current[currentIdx], deferred: true };
                persistQueue(next);
              }
              // 전체 재시도 모드에서는 첫 일시적 실패 시 나머지 항목도 순서 보존을 위해 멈춘다
              if (options.retryDeferred) break;
            } else {
              // 400·422 같은 영구 거절은 안내만 남기고 대기열에서 빼서 뒤의 정상 작업을 막지 않는다
              if (currentIdx !== -1) {
                const next = [...queueRef.current];
                next.splice(currentIdx, 1);
                persistQueue(next);
              }
            }
          }
        }
        return queueRef.current.length === 0;
      })();

      flushLockRef.current = run;
      try {
        return await run;
      } finally {
        if (flushLockRef.current === run) {
          flushLockRef.current = null;
        }
      }
    },
    [executeOp, persistQueue, pickNextReadyIndex],
  );

  /** 새 변경을 대기열에 안전하게 추가하고(진행 중인 앞 요청은 건드리지 않음) 즉시 전송을 시작한다 */
  const enqueueAndFlush = useCallback(
    (op: SyncOp): Promise<boolean> => {
      const inFlightSeq = inFlightSeqRef.current;
      const current = queueRef.current;
      const inFlightIdx = inFlightSeq !== null ? current.findIndex((e) => e.seq === inFlightSeq) : -1;

      if (inFlightIdx !== -1) {
        // 진행 중인 요청은 이미 서버로 나갔으므로 그 뒤쪽 대기열만 합친다
        const before = current.slice(0, inFlightIdx + 1);
        const afterOps = enqueueSyncOp(
          current.slice(inFlightIdx + 1).map((e) => e.op),
          op,
        );
        const oldByOp = new Map<SyncOp, QueuedEntry>(current.slice(inFlightIdx + 1).map((e) => [e.op, e]));
        const nextEntries: QueuedEntry[] = [
          ...before,
          ...afterOps.map((item) => oldByOp.get(item) ?? makeEntry(item, false)),
        ];
        persistQueue(nextEntries);
      } else {
        const mergedOps = enqueueSyncOp(
          current.map((e) => e.op),
          op,
        );
        const oldByOp = new Map<SyncOp, QueuedEntry>(current.map((e) => [e.op, e]));
        // 새로 갱신되거나 추가된 항목은 deferred를 해제해 바로 전송을 시도한다
        const nextEntries: QueuedEntry[] = mergedOps.map((item) => {
          const existing = oldByOp.get(item);
          return existing ?? makeEntry(item, false);
        });
        persistQueue(nextEntries);
      }

      return flushQueue();
    },
    [flushQueue, persistQueue],
  );

  // 화면이 다시 보이거나 온라인으로 돌아오면 날짜를 갱신하고 못 보낸 변경을 다시 보낸다
  useEffect(() => {
    if (!subscribeForeground) return;
    return subscribeForeground(() => {
      refreshToday();
      if (authRef.current && queueRef.current.length > 0) {
        void flushQueue({ retryDeferred: true });
      }
    });
  }, [flushQueue, refreshToday, subscribeForeground]);

  const pushPreferences = useCallback(
    async (payload: UserPreferences): Promise<boolean> => {
      if (!authRef.current) return true;
      const epoch = epochRef.current;
      const result = await tracked(api.savePreferences(payload));
      const stale = epoch !== epochRef.current;
      if (result.ok || (stale && result.reason === "http")) return true;
      if (!stale) {
        setSyncError("보조 설정을 서버에 저장하지 못했어요.");
        if (isRetryableSyncFailure(result)) {
          const oldByOp = new Map<SyncOp, QueuedEntry>(queueRef.current.map((e) => [e.op, e]));
          const mergedOps = enqueueSyncOp(
            queueRef.current.map((e) => e.op),
            { kind: "save-preferences", preferences: payload },
          );
          persistQueue(
            mergedOps.map((item) =>
              item.kind === "save-preferences"
                ? makeEntry(item, true)
                : (oldByOp.get(item) ?? makeEntry(item, false)),
            ),
          );
        }
      }
      return false;
    },
    [api, persistQueue],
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
    // 못 보낸 변경이 기기에 남아 있으면 먼저 올려 보고, 아직 남으면 서버 데이터로 덮어쓰지 않는다
    if (queueRef.current.length > 0) {
      const drained = await flushQueue({ retryDeferred: true });
      if (epoch !== epochRef.current) return { ok: false, error: "로그아웃돼서 서버 데이터를 불러오지 않았어요." };
      if (!drained) {
        const msg = syncErrorRef.current ?? "서버에 아직 보내지 못한 변경이 있어 불러오기를 건너뛰었어요.";
        setSyncError(msg);
        return { ok: false, error: msg };
      }
    }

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
    // 서버 응답을 기다리는 사이 새 오프라인 변경이 생겼으면 덮어쓰지 않는다
    if (queueRef.current.length > 0) {
      return { ok: true };
    }
    dataRef.current = appResult.data;
    setData(appResult.data);
    if (prefsResult.ok) {
      const prefs = prefsResult.data;
      setFixedExpenses(Array.isArray(prefs.fixedExpenses) ? prefs.fixedExpenses : []);
      setMonthlyBudgets(prefs.monthlyBudgets && typeof prefs.monthlyBudgets === "object" ? prefs.monthlyBudgets : {});
      setSavedGoals(prefs.savedGoals && typeof prefs.savedGoals === "object" ? prefs.savedGoals : {});
      setExcludedCategories(Array.isArray(prefs.excludedCategories) ? prefs.excludedCategories : []);
      setDailyBaselineState(normalizeDailyBaseline(prefs.dailyBaseline));
    }
    setSyncError(null);
    return { ok: true };
  }, [api, flushQueue]);

  const uploadAppData = useCallback(
    async (payload: AppData): Promise<AuthActionResult> => {
      const epoch = epochRef.current;
      const result = await tracked(api.replaceAppData(payload));
      if (epoch !== epochRef.current) return { ok: false, error: "로그아웃돼서 서버에 올리지 않았어요." };
      if (!result.ok) {
        const msg = failureMessage(result, "서버에 데이터를 올리지 못했어요.", "서버와 연결하지 못했어요.");
        setSyncError(msg);
        if (isRetryableSyncFailure(result)) {
          const mergedOps = enqueueSyncOp(
            queueRef.current.map((e) => e.op),
            { kind: "replace-app-data", data: payload },
          );
          persistQueue(mergedOps.map((item) => makeEntry(item, true)));
        }
        return { ok: false, error: msg };
      }
      // 전체 교체에 성공했으므로 이전 앱 데이터 항목 대기열은 정리한다 (보조 설정 대기열만 유지)
      persistQueue(queueRef.current.filter((e) => e.op.kind === "save-preferences"));
      dataRef.current = result.data;
      setData(result.data);
      setSyncError(null);
      return { ok: true };
    },
    [api, persistQueue],
  );

  const uploadLocalDataToServer = useCallback(async (): Promise<AuthActionResult> => {
    const result = await uploadAppData(dataRef.current);
    if (result.ok) {
      await pushPreferences(prefsRef.current);
    }
    return result;
  }, [pushPreferences, uploadAppData]);

  const retrySync = useCallback(async (): Promise<AuthActionResult> => {
    if (!authRef.current) return { ok: true };
    const drained = await flushQueue({ retryDeferred: true });
    return drained ? { ok: true } : { ok: false, error: syncErrorRef.current ?? "동기화에 실패했어요." };
  }, [flushQueue]);

  // 앱 시작 시 서버 세션 확인 → 로그인 상태면 못 보낸 변경을 먼저 올린 뒤 서버 데이터 불러오기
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
          authRef.current = session.authenticated;
          setUser(session.user);
          if (session.authenticated) {
            await pullFromServer();
          }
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
      // 새 로그인 시작 시 이전 비로그인/잔여 대기열은 선택한 동기화 방향에 맞게 정리한다
      persistQueue([]);
      if (uploadLocal) {
        await uploadAppData(dataRef.current);
        await pushPreferences(prefsRef.current);
      } else {
        await pullFromServer();
      }
      return { ok: true };
    },
    [api, persistQueue, pullFromServer, pushPreferences, uploadAppData],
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
      persistQueue([]);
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
    [api, persistQueue, pullFromServer, pushPreferences, uploadAppData],
  );

  /** 예약된 저장 타이머를 취소한다. 다음 계정으로 저장 요청이 나가지 않게 로그아웃·탈퇴 때 쓴다 */
  const cancelScheduledSaves = useCallback(() => {
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
    profileTimerRef.current = null;
    prefsTimerRef.current = null;
    profileFlushRef.current = null;
    prefsFlushRef.current = null;
    pendingProfilePatchRef.current = {};
  }, []);

  /** 서버 세션이 끝난 뒤의 공통 정리. 기기 데이터는 건드리지 않는다 */
  const endSession = useCallback(() => {
    epochRef.current += 1;
    authRef.current = false;
    cancelScheduledSaves();
    persistQueue([]);
    setAuthenticated(false);
    setUser(null);
    setSyncError(null);
  }, [cancelScheduledSaves, persistQueue]);

  const logout = useCallback(async (): Promise<AuthActionResult> => {
    // 예약된 저장(디바운스 중인 프로필·보조 설정)을 타이머를 기다리지 않고 먼저 보내 본다
    const pending = [profileFlushRef.current, prefsFlushRef.current].filter((f) => f !== null);
    if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
    if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
    profileTimerRef.current = null;
    prefsTimerRef.current = null;
    profileFlushRef.current = null;
    prefsFlushRef.current = null;
    const results = await Promise.all(pending.map((flush) => flush()));
    const unsaved = hasUnsavedChanges({
      syncError: syncErrorRef.current,
      flushFailed: results.includes(false),
      inFlight: inflight.count,
      pendingCount: queueRef.current.length,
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
    setDailyBaselineState(emptyPrefsValue.dailyBaseline);
    // 다음 사람이 첫 방문처럼 처음 안내를 보게 한다
    setOnboardingReopened(false);
    setOnboarded(false);
    return { ok: true };
  }, [api, confirm, endSession]);

  const deleteAccount = useCallback(async (): Promise<AuthActionResult> => {
    const result = await api.deleteAccount();
    if (!result.ok) {
      return { ok: false, error: failureMessage(result, "계정 탈퇴를 처리하지 못했어요.", "서버에 연결할 수 없어요.") };
    }
    // 탈퇴하면 이 기기의 데이터가 유일한 사본이라 지우지 않는다
    endSession();
    return { ok: true };
  }, [api, endSession]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<AuthActionResult> => {
      const result = await api.changePassword({ currentPassword, newPassword });
      if (result.ok) return { ok: true };
      return {
        ok: false,
        error: failureMessage(
          result,
          "비밀번호를 바꾸지 못했어요.",
          // 요청은 닿았는데 응답만 놓쳤을 수도 있다
          "서버의 응답을 받지 못했어요. 연결을 확인하고 다시 시도해 주세요. 이미 바뀌었다면 새 비밀번호로 로그인하면 돼요.",
        ),
      };
    },
    [api],
  );

  const syncProfile = useCallback(
    (patch: ProfilePatch) => {
      if (!authRef.current) return;
      // 이름과 예산을 짧은 간격으로 연달아 바꿔도 앞의 필드가 덮어써지지 않게 누적 합친다
      pendingProfilePatchRef.current = { ...pendingProfilePatchRef.current, ...patch };
      if (profileTimerRef.current) clearTimeout(profileTimerRef.current);
      const send = async (): Promise<boolean> => {
        const merged = pendingProfilePatchRef.current;
        pendingProfilePatchRef.current = {};
        if (Object.keys(merged).length === 0) return true;

        const epoch = epochRef.current;
        const result = await tracked(api.updateProfile(merged));
        if (epoch !== epochRef.current) return result.ok;
        if (result.ok) {
          setUser(result.data);
          setSyncError(null);
        } else {
          setSyncError(failureMessage(result, "프로필 저장에 실패했어요.", "서버와 동기화하지 못했어요."));
          if (isRetryableSyncFailure(result)) {
            const oldByOp = new Map<SyncOp, QueuedEntry>(queueRef.current.map((e) => [e.op, e]));
            const mergedOps = enqueueSyncOp(
              queueRef.current.map((e) => e.op),
              { kind: "update-profile", patch: merged },
            );
            persistQueue(
              mergedOps.map((item) =>
                item.kind === "update-profile"
                  ? makeEntry(item, true)
                  : (oldByOp.get(item) ?? makeEntry(item, false)),
              ),
            );
          }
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
    [api, persistQueue],
  );

  const addEvent = useCallback(
    (prediction: EventPrediction, source: PredictionSource) => {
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
      const apply = (prev: AppData): AppData => ({ ...prev, events: [...prev.events, event] });
      dataRef.current = apply(dataRef.current);
      setData(apply);

      if (authRef.current) {
        const { id: _tempId, ...body } = event;
        void _tempId;
        void enqueueAndFlush({ kind: "create-event", tempId, event: body });
      }

      return event;
    },
    [enqueueAndFlush, randomUUID],
  );

  const findEvent = useCallback(
    (id: string) => data.events.find((e) => e.id === id || e.id === savedEventIds[id]),
    [data.events, savedEventIds],
  );

  const updateEvent = useCallback(
    (id: string, patch: UpdateEventPatch) => {
      const apply = (prev: AppData): AppData => ({
        ...prev,
        events: prev.events.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      });
      // setData에 넘긴 함수는 나중에 실행될 수 있어서, 서버에 보낼 값은 여기서 따로 계산한다
      dataRef.current = apply(dataRef.current);
      setData(apply);
      const target = dataRef.current.events.find((e) => e.id === id);

      if (authRef.current && target) {
        const { id: _id, ...body } = target;
        void _id;
        // 임시 id여도 전체 교체(PUT /api/app-data) 대신 대기열의 생성 항목에 합치거나 순서대로 보낸다
        void enqueueAndFlush({ kind: "update-event", id, event: body });
      }
    },
    [enqueueAndFlush],
  );

  const removeEvent = useCallback(
    (id: string) => {
      const apply = (prev: AppData): AppData => ({
        ...prev,
        events: prev.events.filter((e) => e.id !== id),
        transactions: prev.transactions.map((t) => (t.eventId === id ? { ...t, eventId: undefined } : t)),
      });
      dataRef.current = apply(dataRef.current);
      setData(apply);

      if (authRef.current) {
        const hasPendingCreate = queueRef.current.some((e) => e.op.kind === "create-event" && e.op.tempId === id);
        if (isServerId(id) || hasPendingCreate) {
          void enqueueAndFlush({ kind: "delete-event", id });
        }
      }
    },
    [enqueueAndFlush],
  );

  const addTransaction = useCallback(
    (input: NewTransactionInput) => {
      const tempId = `tx_${randomUUID().slice(0, 8)}`;
      const tx: Transaction = {
        id: tempId,
        ...input,
      };
      const apply = (prev: AppData): AppData => ({ ...prev, transactions: [...prev.transactions, tx] });
      dataRef.current = apply(dataRef.current);
      setData(apply);

      if (authRef.current) {
        void enqueueAndFlush({ kind: "create-transaction", tempId, tx: input });
      }

      return tx;
    },
    [enqueueAndFlush, randomUUID],
  );

  const updateTransaction = useCallback(
    (id: string, patch: UpdateTransactionPatch) => {
      const apply = (prev: AppData): AppData => ({
        ...prev,
        transactions: prev.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      });
      // setData에 넘긴 함수는 나중에 실행될 수 있어서, 서버에 보낼 값은 여기서 따로 계산한다
      dataRef.current = apply(dataRef.current);
      setData(apply);
      const target = dataRef.current.transactions.find((t) => t.id === id);

      if (authRef.current && target) {
        const { id: _id, ...body } = target;
        void _id;
        // 임시 id여도 전체 교체 대신 대기열에서 생성 항목과 합치거나 순서대로 보낸다
        void enqueueAndFlush({ kind: "update-transaction", id, tx: body });
      }
    },
    [enqueueAndFlush],
  );

  const removeTransaction = useCallback(
    (id: string) => {
      const apply = (prev: AppData): AppData => ({
        ...prev,
        transactions: prev.transactions.filter((t) => t.id !== id),
      });
      dataRef.current = apply(dataRef.current);
      setData(apply);

      if (authRef.current) {
        const hasPendingCreate = queueRef.current.some(
          (e) => e.op.kind === "create-transaction" && e.op.tempId === id,
        );
        if (isServerId(id) || hasPendingCreate) {
          void enqueueAndFlush({ kind: "delete-transaction", id });
        }
      }
    },
    [enqueueAndFlush],
  );

  const importTransactions = useCallback(
    (inputs: NewTransactionInput[]) => {
      const created: Transaction[] = inputs.map((input) => ({
        id: `tx_${randomUUID().slice(0, 8)}`,
        ...input,
      }));
      if (created.length === 0) return 0;
      const next: AppData = { ...dataRef.current, transactions: [...dataRef.current.transactions, ...created] };
      dataRef.current = next;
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
      dataRef.current = next;
      setData(next);
      if (authRef.current) {
        void uploadAppData(next);
      }
    },
    [uploadAppData],
  );

  const setBudget = useCallback(
    (budget: number) => {
      const apply = (prev: AppData): AppData => ({ ...prev, budget });
      dataRef.current = apply(dataRef.current);
      setData(apply);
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
      const apply = (prev: AppData): AppData => ({ ...prev, userName });
      dataRef.current = apply(dataRef.current);
      setData(apply);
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

  const setDailyBaseline = useCallback(
    (baseline: DailyBaseline) => {
      const normalized = normalizeDailyBaseline(baseline);
      setDailyBaselineState(normalized);
      schedulePreferencesSync({ ...prefsRef.current, dailyBaseline: normalized });
    },
    [schedulePreferencesSync],
  );

  const replaceBackupExtras = useCallback(
    (extras: UserPreferences) => {
      const normalizedBaseline = normalizeDailyBaseline(extras.dailyBaseline);
      setFixedExpenses(extras.fixedExpenses);
      setMonthlyBudgets(extras.monthlyBudgets);
      setSavedGoals(extras.savedGoals);
      setExcludedCategories(extras.excludedCategories);
      setDailyBaselineState(normalizedBaseline);
      void pushPreferences({ ...extras, dailyBaseline: normalizedBaseline });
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
    () => ({ fixedExpenses: [], monthlyBudgets: {}, savedGoals: {}, excludedCategories: [], dailyBaseline: {} }),
    [],
  );

  const resetToMock = useCallback(() => {
    const next = createMockData(today);
    dataRef.current = next;
    setData(next);
    setFixedExpenses([]);
    setSavedGoals({});
    setMonthlyBudgets({});
    setExcludedCategories([]);
    setDailyBaselineState({});
    setOnboardingReopened(false);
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
    dataRef.current = next;
    setData(next);
    setFixedExpenses([]);
    setSavedGoals({});
    setMonthlyBudgets({});
    setExcludedCategories([]);
    setDailyBaselineState({});
    setOnboardingReopened(false);
    setOnboarded(true);
    if (authRef.current) {
      void uploadAppData(next);
      void pushPreferences(emptyPrefs);
    }
  }, [emptyPrefs, pushPreferences, uploadAppData]);

  const completeOnboarding = useCallback(
    (options: OnboardingOptions) => {
      setOnboardingReopened(false);
      setOnboarded(true);
      if (options.mode === "sample") {
        // 로그아웃으로 비운 기기에서는 보여줄 샘플이 없으니 새로 만든다
        const current = dataRef.current;
        if (!authRef.current && current.transactions.length === 0 && current.events.length === 0) {
          const mock = createMockData(today);
          dataRef.current = mock;
          setData(mock);
        }
        return;
      }

      // 'update' 모드이거나 로그인 상태에서는 기존 거래·일정·서버 데이터를 절대 덮어쓰지 않고
      // 이름·예산·하루 생활비 시작값(·선택 첫 일정)만 안전하게 갱신한다.
      if (options.mode === "update" || authRef.current) {
        const nextName = options.userName !== undefined ? options.userName.trim() || "나" : dataRef.current.userName;
        const nextBudget =
          options.budget !== undefined ? Math.max(0, Math.round(options.budget)) : dataRef.current.budget;
        const profilePatch: ProfilePatch = {};
        if (nextName !== dataRef.current.userName) profilePatch.userName = nextName;
        if (nextBudget !== dataRef.current.budget) profilePatch.budget = nextBudget;
        if (Object.keys(profilePatch).length > 0) {
          const updated: AppData = { ...dataRef.current, userName: nextName, budget: nextBudget };
          dataRef.current = updated;
          setData(updated);
          syncProfile(profilePatch);
        }
        if (options.dailyBaseline !== undefined) {
          const normalizedBaseline = normalizeDailyBaseline(options.dailyBaseline);
          setDailyBaselineState(normalizedBaseline);
          schedulePreferencesSync({ ...prefsRef.current, dailyBaseline: normalizedBaseline });
        }
        if (options.firstEvent) {
          addEvent(options.firstEvent.prediction, options.firstEvent.source);
        }
        return;
      }

      const imported: Transaction[] = (options.transactions ?? []).map((input) => ({
        id: `tx_${randomUUID().slice(0, 8)}`,
        ...input,
      }));
      const initialEvents: CalendarEvent[] = options.firstEvent
        ? [
            {
              id: `ev_${randomUUID().slice(0, 8)}`,
              title: options.firstEvent.prediction.title,
              startDate: options.firstEvent.prediction.startDate,
              endDate: options.firstEvent.prediction.endDate,
              eventType: options.firstEvent.prediction.eventType,
              location: options.firstEvent.prediction.location,
              people: options.firstEvent.prediction.people,
              prediction: options.firstEvent.prediction,
              source: options.firstEvent.source,
            },
          ]
        : [];
      const normalizedBaseline = normalizeDailyBaseline(options.dailyBaseline);
      const next: AppData = {
        userName: options.userName?.trim() || "나",
        budget: Math.max(0, Math.round(options.budget ?? 1_200_000)),
        transactions: imported,
        events: initialEvents,
      };
      dataRef.current = next;
      setData(next);
      setFixedExpenses([]);
      setSavedGoals({});
      setMonthlyBudgets({});
      setExcludedCategories([]);
      setDailyBaselineState(normalizedBaseline);
    },
    [addEvent, randomUUID, schedulePreferencesSync, syncProfile, today],
  );

  const dismissOnboarding = useCallback(() => {
    setOnboardingReopened(false);
    setOnboarded(true);
  }, []);

  const reopenOnboarding = useCallback(() => {
    setOnboardingReopened(true);
    setOnboarded(false);
  }, []);

  const auth = useMemo<AuthState>(
    () => ({
      serverConfigured,
      authenticated,
      loading: authLoading,
      user,
      syncError,
      pendingSyncCount,
      login,
      signup,
      logout,
      deleteAccount,
      changePassword,
      uploadLocalDataToServer,
      pullFromServer,
      retrySync,
    }),
    [
      serverConfigured,
      authenticated,
      authLoading,
      user,
      syncError,
      pendingSyncCount,
      login,
      signup,
      logout,
      deleteAccount,
      changePassword,
      uploadLocalDataToServer,
      pullFromServer,
      retrySync,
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
      dailyBaseline,
      onboarded,
      onboardingReopened,
      auth,
      addEvent,
      findEvent,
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
      setDailyBaseline,
      setUserName,
      addFixedExpense,
      updateFixedExpense,
      removeFixedExpense,
      replaceFixedExpenses,
      replaceBackupExtras,
      saveMonthGoal,
      clearMonthGoal,
      completeOnboarding,
      dismissOnboarding,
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
      dailyBaseline,
      onboarded,
      onboardingReopened,
      auth,
      addEvent,
      findEvent,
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
      setDailyBaseline,
      setUserName,
      addFixedExpense,
      updateFixedExpense,
      removeFixedExpense,
      replaceFixedExpenses,
      replaceBackupExtras,
      saveMonthGoal,
      clearMonthGoal,
      completeOnboarding,
      dismissOnboarding,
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

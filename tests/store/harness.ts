// store.tsx의 Provider를 실제로 띄워서, 어떤 요청이 나가고 무엇이 저장되는지 기록하는 도구.
// 브라우저 대신 happy-dom을, 서버 대신 가짜 fetch를 쓴다.

import { act, createElement, type ReactNode } from "react";
import { Window } from "happy-dom";
import type { AppPlatform } from "@planny/core/platform";
import type { AppData, CalendarEvent, EventPrediction, Transaction } from "@planny/core/types";

// react-dom은 불러올 때 window가 있는지 보기 때문에 가장 먼저 넣는다
const win = new Window({ url: "http://localhost:3000/" });
const define = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define("window", win);
define("document", win.document);
define("localStorage", win.localStorage);
define("IS_REACT_ACT_ENVIRONMENT", true);

export const KEYS = {
  data: "calendar-ai:data:v1",
  fixed: "planny:fixed-expenses:v1",
  goals: "planny:monthly-goals:v1",
  budgets: "planny:monthly-budgets:v1",
  excluded: "planny:excluded-categories:v1",
  baseline: "planny:daily-baseline:v1",
  onboarded: "planny:onboarded:v1",
  queue: "planny:sync-queue:v1",
} as const;

export const EVENT_ID = "11111111-1111-4111-8111-111111111111";
export const TX_ID = "22222222-2222-4222-8222-222222222222";
export const USER = { email: "a@example.com", userName: "가", budget: 900_000 };
export const NO_PREFS = { fixedExpenses: [], monthlyBudgets: {}, savedGoals: {}, excludedCategories: [], dailyBaseline: {} };

export const prediction: EventPrediction = {
  title: "저녁 모임",
  startDate: "2026-12-19",
  endDate: "2026-12-19",
  eventType: "friends",
  location: "성수",
  people: ["민지"],
  items: [{ category: "meal", label: "저녁", amount: 30_000 }],
  reasons: [],
  savingTips: [],
};

export const serverEvent: CalendarEvent = {
  id: EVENT_ID,
  title: "서버 일정",
  startDate: "2026-12-20",
  endDate: "2026-12-20",
  eventType: "friends",
  location: null,
  people: [],
  prediction,
  source: "mock",
};

export const serverTx: Transaction = {
  id: TX_ID,
  date: "2026-12-10",
  amount: 5_000,
  category: "meal",
  merchant: "서버 식당",
  eventId: EVENT_ID,
};

export const serverData: AppData = { userName: "서버", budget: 700_000, events: [serverEvent], transactions: [serverTx] };
export const localData: AppData = {
  userName: "기기",
  budget: 500_000,
  events: [],
  transactions: [{ id: "tx_local", date: "2026-12-01", amount: 1_000, category: "cafe", merchant: "기기 카페" }],
};

type Reply = { status?: number; body?: unknown } | "network-error" | "bad-body";
export type Handler = Reply | ((body: unknown) => Reply | Promise<Reply>);

export interface Call {
  key: string;
  body: unknown;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function mount(options: {
  stored?: Partial<Record<keyof typeof KEYS, unknown>>;
  routes?: Record<string, Handler>;
  brokenStorage?: boolean;
} = {}) {
  win.localStorage.clear();
  for (const [name, value] of Object.entries(options.stored ?? {})) {
    win.localStorage.setItem(KEYS[name as keyof typeof KEYS], typeof value === "string" ? value : JSON.stringify(value));
  }
  const broken = () => {
    throw new Error("storage blocked");
  };
  define("localStorage", options.brokenStorage ? { getItem: broken, setItem: broken } : win.localStorage);

  const calls: Call[] = [];
  const routes: Record<string, Handler> = {
    "GET /api/auth/session": { body: { serverConfigured: true, authenticated: false, user: null } },
    "GET /api/app-data": { body: serverData },
    "GET /api/me/preferences": { body: NO_PREFS },
    "PUT /api/me/preferences": { status: 204 },
    "PUT /api/app-data": (body) => ({ body }),
    "PATCH /api/me": { body: USER },
    "POST /api/auth/login": { body: { authenticated: true, user: USER } },
    "POST /api/auth/signup": { body: { authenticated: true, user: USER } },
    "POST /api/auth/logout": { status: 204 },
    "DELETE /api/me": { status: 204 },
    "PUT /api/me/password": { status: 204 },
    ...options.routes,
  };
  define("fetch", async (input: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${input}`;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    if (body !== undefined) {
      const type = new Headers(init.headers).get("Content-Type");
      if (type !== "application/json") throw new Error(`Content-Type이 없어요: ${key}`);
    }
    calls.push({ key, body });
    const handler = routes[key];
    if (handler === undefined) throw new Error(`준비하지 않은 요청이에요: ${key}`);
    const reply = typeof handler === "function" ? await handler(body) : handler;
    if (reply === "network-error") throw new TypeError("fetch failed");
    if (reply === "bad-body") return new Response("<html>", { status: 200 });
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), { status });
  });

  const confirms: string[] = [];
  const confirmAnswer = { value: true };
  (win as unknown as { confirm: (m: string) => boolean }).confirm = (message) => {
    confirms.push(message);
    return confirmAnswer.value;
  };

  const { AppDataProvider } = await import("@/lib/web/AppDataProvider");
  const app = await render((children) => createElement(AppDataProvider, null, children));
  return {
    get store() {
      return app.store;
    },
    run: app.run,
    unmount: app.unmount,
    calls,
    routes,
    confirms,
    confirmAnswer,
    /** 지금까지의 요청을 꺼내고 비운다 */
    take(): Call[] {
      return calls.splice(0);
    },
    read(name: keyof typeof KEYS): unknown {
      const raw = win.localStorage.getItem(KEYS[name]);
      return raw === null ? null : JSON.parse(raw);
    },
  };
}

/** 웹이 아닌 구현을 끼워서 띄운다 */
export async function mountPlatform(platform: AppPlatform) {
  const { AppDataStoreProvider } = await import("@/lib/store");
  return render((children) => createElement(AppDataStoreProvider, { platform }, children));
}

async function render(wrap: (children: ReactNode) => ReactNode) {
  const { createRoot } = await import("react-dom/client");
  const { useAppData } = await import("@/lib/store");
  type Store = ReturnType<typeof useAppData>;
  const latest: { store: Store | null } = { store: null };
  function Probe() {
    const store = useAppData();
    latest.store = store;
    return null;
  }
  const container = win.document.createElement("div") as unknown as Element;
  const root = createRoot(container);
  await act(async () => {
    root.render(wrap(createElement(Probe)));
    await sleep(5);
  });
  return {
    get store(): Store {
      if (!latest.store) throw new Error("아직 그려지지 않았어요");
      return latest.store;
    },
    /** 동작을 실행하고 응답과 다시 그리기가 끝날 때까지 기다린다 */
    async run<T>(action: (store: Store) => T | Promise<T>, waitMs = 5): Promise<T> {
      let result!: T;
      await act(async () => {
        result = await action(latest.store!);
        await sleep(waitMs);
      });
      return result;
    },
    async unmount() {
      await act(async () => root.unmount());
    },
  };
}

/** 로그인돼 있고 서버 데이터를 이미 불러온 상태 */
export async function mountLoggedIn(routes: Record<string, Handler> = {}) {
  const app = await mount({
    stored: { data: localData },
    routes: { "GET /api/auth/session": { body: { serverConfigured: true, authenticated: true, user: USER } }, ...routes },
  });
  app.take();
  return app;
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

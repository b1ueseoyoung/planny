// 웹의 서버 통신. 로그인 쿠키를 관리하는 Next BFF(/api/*)를 거쳐 Spring Boot 서버와 주고받는다.

import type { ApiResult, AuthUser, PlannyApi, SessionCheck, UserPreferences } from "@planny/core/platform";
import type { AppData, CalendarEvent, Transaction } from "@planny/core/types";
import { toEventBody, toTransactionBody } from "@planny/core/server-payload";

async function readErrorMessage(res: Response): Promise<string | null> {
  try {
    const json = (await res.json()) as {
      detail?: string;
      errors?: { field?: string; message?: string }[];
    };
    return json.errors?.[0]?.message || json.detail || null;
  } catch {
    return null;
  }
}

async function send<T>(path: string, init: RequestInit, read: (res: Response) => Promise<T>): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    return { ok: false, reason: "network" };
  }
  if (!res.ok) return { ok: false, reason: "http", status: res.status, message: await readErrorMessage(res) };
  try {
    return { ok: true, data: await read(res) };
  } catch {
    return { ok: false, reason: "bad-body" };
  }
}

const readJson = <T>(res: Response) => res.json() as Promise<T>;
const ignoreBody = async () => undefined;

function withBody(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function remove(path: string): Promise<ApiResult> {
  const result = await send(path, { method: "DELETE" }, ignoreBody);
  if (!result.ok && result.reason === "http" && result.status === 404) return { ok: true, data: undefined };
  return result;
}

async function authenticate(path: string, body: unknown): Promise<ApiResult<AuthUser | null>> {
  return send(path, withBody("POST", body), async (res) => (await readJson<{ user: AuthUser | null }>(res)).user);
}

export const webApi: PlannyApi = {
  async getSession(): Promise<SessionCheck | null> {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      // 502·503이어도 본문에 serverConfigured가 들어 있다
      const body = await readJson<Omit<SessionCheck, "confirmed">>(res);
      return {
        serverConfigured: Boolean(body.serverConfigured),
        confirmed: res.ok,
        authenticated: body.authenticated,
        user: body.user,
      };
    } catch {
      return null;
    }
  },
  login: (input) => authenticate("/api/auth/login", input),
  signup: (input) => authenticate("/api/auth/signup", input),
  logout: () => send("/api/auth/logout", { method: "POST" }, ignoreBody),
  deleteAccount: () => send("/api/me", { method: "DELETE" }, ignoreBody),
  changePassword: (input) => send("/api/me/password", withBody("PUT", input), ignoreBody),
  updateProfile: (patch) => send("/api/me", withBody("PATCH", patch), readJson<AuthUser>),
  getAppData: () => send("/api/app-data", { cache: "no-store" }, readJson<AppData>),
  replaceAppData: (data) => send("/api/app-data", withBody("PUT", data), readJson<AppData>),
  getPreferences: () => send("/api/me/preferences", { cache: "no-store" }, readJson<Partial<UserPreferences>>),
  savePreferences: (preferences) => send("/api/me/preferences", withBody("PUT", preferences), ignoreBody),
  createEvent: (event) => send("/api/events", withBody("POST", toEventBody(event)), readJson<CalendarEvent>),
  updateEvent: (id, event) =>
    send(`/api/events/${encodeURIComponent(id)}`, withBody("PUT", toEventBody(event)), ignoreBody),
  deleteEvent: (id) => remove(`/api/events/${encodeURIComponent(id)}`),
  createTransaction: (tx) => send("/api/transactions", withBody("POST", toTransactionBody(tx)), readJson<Transaction>),
  updateTransaction: (id, tx) =>
    send(`/api/transactions/${encodeURIComponent(id)}`, withBody("PUT", toTransactionBody(tx)), ignoreBody),
  deleteTransaction: (id) => remove(`/api/transactions/${encodeURIComponent(id)}`),
};

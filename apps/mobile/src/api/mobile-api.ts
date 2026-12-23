// 모바일 앱 전용 Spring Boot API 클라이언트(/api/v1/*).
// 쿠키 기반 Next BFF를 거치지 않고 Spring 서버에 Bearer 토큰으로 직접 통신하며,
// 토큰은 SecureTokenStore(expo-secure-store)에만 보관하고 로그로 출력하지 않는다.

import type { ApiResult, AuthUser, PlannyApi, SessionCheck, UserPreferences } from "@planny/core/platform";
import { toEventBody, toTransactionBody } from "@planny/core/server-payload";
import type { AppData, CalendarEvent, Transaction } from "@planny/core/types";
import {
  createSingleFlightRefresher,
  isAuthTokenResponse,
  type FetchLike,
  type SingleFlightRefresher,
} from "../auth/token-refresher";
import type { AuthTokens, SecureTokenStore } from "../auth/token-store";
import { timedFetch } from "./fetch-with-timeout";

export interface MobileApiOptions {
  /** Spring Boot API 서버 주소 (예: https://api.planny.example). 비어 있으면 기기 전용 모드로 동작한다 */
  baseUrl: string | null | undefined;
  tokenStore: SecureTokenStore;
  fetchImpl?: FetchLike;
  /** AI 예측 클라이언트와 갱신 잠금을 공유할 때 주입한다 */
  refresher?: SingleFlightRefresher | null;
}

export function normalizeApiBaseUrl(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  return trimmed.replace(/\/+$/, "");
}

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

const readJson = <T>(res: Response) => res.json() as Promise<T>;
const ignoreBody = async () => undefined;

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function createMobileApi(options: MobileApiOptions): PlannyApi {
  const baseUrl = normalizeApiBaseUrl(options.baseUrl);
  const { tokenStore } = options;
  const doFetch: FetchLike = options.fetchImpl ?? timedFetch;
  const refresher =
    options.refresher !== undefined
      ? options.refresher
      : baseUrl
        ? createSingleFlightRefresher({ baseUrl, tokenStore, fetchImpl: doFetch })
        : null;

  function withBearer(init: RequestInit, accessToken: string): RequestInit {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return { ...init, headers };
  }

  async function authedSend<T>(
    path: string,
    init: RequestInit,
    read: (res: Response) => Promise<T>,
  ): Promise<ApiResult<T>> {
    if (!baseUrl || !refresher) {
      return { ok: false, reason: "network" };
    }

    let tokens: AuthTokens | null;
    try {
      tokens = await tokenStore.read();
    } catch {
      return { ok: false, reason: "network" };
    }

    if (!tokens) {
      return { ok: false, reason: "http", status: 401, message: "로그인이 필요해요." };
    }

    let accessToken = tokens.accessToken;
    if (!accessToken) {
      const refreshed = await refresher.refresh();
      if (refreshed.kind === "rejected") {
        return { ok: false, reason: "http", status: 401, message: "로그인이 만료됐어요. 다시 로그인해 주세요." };
      }
      if (refreshed.kind === "transient") {
        return { ok: false, reason: "network" };
      }
      accessToken = refreshed.tokens.accessToken;
    }

    let res: Response;
    try {
      res = await doFetch(`${baseUrl}${path}`, withBearer(init, accessToken));
    } catch {
      return { ok: false, reason: "network" };
    }

    if (res.status === 401) {
      const outcome = await refresher.refresh(accessToken);
      if (outcome.kind === "rejected") {
        return { ok: false, reason: "http", status: 401, message: "로그인이 만료됐어요. 다시 로그인해 주세요." };
      }
      if (outcome.kind === "transient") {
        return { ok: false, reason: "network" };
      }
      try {
        res = await doFetch(`${baseUrl}${path}`, withBearer(init, outcome.tokens.accessToken));
      } catch {
        return { ok: false, reason: "network" };
      }
    }

    if (!res.ok) {
      return { ok: false, reason: "http", status: res.status, message: await readErrorMessage(res) };
    }

    try {
      return { ok: true, data: await read(res) };
    } catch {
      return { ok: false, reason: "bad-body" };
    }
  }

  async function authenticate(path: string, body: unknown): Promise<ApiResult<AuthUser | null>> {
    if (!baseUrl || !refresher) {
      return {
        ok: false,
        reason: "http",
        status: 503,
        message: "서버 주소(EXPO_PUBLIC_API_URL)가 설정되지 않았어요.",
      };
    }

    let res: Response;
    try {
      res = await doFetch(`${baseUrl}${path}`, jsonInit("POST", body));
    } catch {
      return { ok: false, reason: "network" };
    }

    if (!res.ok) {
      return { ok: false, reason: "http", status: res.status, message: await readErrorMessage(res) };
    }

    const json: unknown = await res.json().catch(() => null);
    if (!isAuthTokenResponse(json)) {
      return { ok: false, reason: "bad-body" };
    }

    refresher.invalidate();
    try {
      await tokenStore.save({ accessToken: json.accessToken, refreshToken: json.refreshToken });
    } catch {
      return { ok: false, reason: "http", status: 500, message: "기기에 로그인 정보를 저장하지 못했어요." };
    }

    // 토큰을 저장한 뒤 내 정보(이름·예산)를 불러온다. 일시 실패여도 로그인 자체는 유지한다.
    let user: AuthUser | null = null;
    try {
      const meRes = await doFetch(`${baseUrl}/api/v1/me`, withBearer({ method: "GET" }, json.accessToken));
      if (meRes.ok) {
        user = await readJson<AuthUser>(meRes);
      }
    } catch {
      user = null;
    }

    return { ok: true, data: user };
  }

  async function remove(path: string): Promise<ApiResult> {
    const result = await authedSend(path, { method: "DELETE" }, ignoreBody);
    if (!result.ok && result.reason === "http" && result.status === 404) {
      return { ok: true, data: undefined };
    }
    return result;
  }

  return {
    async getSession(): Promise<SessionCheck | null> {
      if (!baseUrl) {
        return { serverConfigured: false, confirmed: true, authenticated: false, user: null };
      }

      let tokens: AuthTokens | null;
      try {
        tokens = await tokenStore.read();
      } catch {
        return { serverConfigured: true, confirmed: false, authenticated: false, user: null };
      }

      if (!tokens) {
        return { serverConfigured: true, confirmed: true, authenticated: false, user: null };
      }

      const me = await authedSend<AuthUser>("/api/v1/me", { method: "GET" }, readJson);
      if (me.ok) {
        return { serverConfigured: true, confirmed: true, authenticated: true, user: me.data };
      }
      if (me.reason === "http" && me.status === 401) {
        return { serverConfigured: true, confirmed: true, authenticated: false, user: null };
      }
      return { serverConfigured: true, confirmed: false, authenticated: false, user: null };
    },

    login: (input) => authenticate("/api/v1/auth/login", input),

    signup: (input) =>
      authenticate("/api/v1/auth/signup", {
        email: input.email,
        password: input.password,
        ...(input.userName ? { userName: input.userName } : {}),
      }),

    async logout(): Promise<ApiResult> {
      refresher?.invalidate();

      let refreshToken: string | null = null;
      try {
        refreshToken = (await tokenStore.read())?.refreshToken ?? null;
      } catch {
        refreshToken = null;
      }

      if (baseUrl && refreshToken) {
        // 오프라인이거나 이미 만료된 토큰이어도 기기의 토큰과 계정 데이터는 안전하게 지운다.
        await doFetch(`${baseUrl}/api/v1/auth/logout`, jsonInit("POST", { refreshToken })).catch(
          () => undefined,
        );
      }

      try {
        await tokenStore.clear();
      } catch {
        return { ok: false, reason: "http", status: 500, message: "기기의 로그인 토큰을 지우지 못했어요." };
      }

      return { ok: true, data: undefined };
    },

    async deleteAccount(): Promise<ApiResult> {
      const result = await authedSend("/api/v1/me", { method: "DELETE" }, ignoreBody);
      if (!result.ok) return result;
      refresher?.invalidate();
      await tokenStore.clear().catch(() => undefined);
      return { ok: true, data: undefined };
    },

    async changePassword(input): Promise<ApiResult> {
      const result = await authedSend<unknown>("/api/v1/me/password", jsonInit("PUT", input), readJson);
      if (!result.ok) return result;
      if (!isAuthTokenResponse(result.data)) return { ok: false, reason: "bad-body" };
      const { accessToken, refreshToken } = result.data;
      // 예전 토큰은 모두 폐기됐다. 진행 중이던 갱신이 예전 토큰으로 새 토큰을 덮어쓰지 못하게 한다
      refresher?.invalidate();
      try {
        await tokenStore.save({ accessToken, refreshToken });
      } catch {
        return {
          ok: false,
          reason: "http",
          status: 500,
          message: "비밀번호는 바뀌었지만 이 기기에 로그인 정보를 저장하지 못했어요. 새 비밀번호로 다시 로그인해 주세요.",
        };
      }
      return { ok: true, data: undefined };
    },

    updateProfile: (patch) => authedSend("/api/v1/me", jsonInit("PATCH", patch), readJson<AuthUser>),
    getAppData: () => authedSend("/api/v1/app-data", { method: "GET" }, readJson<AppData>),
    replaceAppData: (data) => authedSend("/api/v1/app-data", jsonInit("PUT", data), readJson<AppData>),
    getPreferences: () =>
      authedSend("/api/v1/me/preferences", { method: "GET" }, readJson<Partial<UserPreferences>>),
    savePreferences: (preferences) =>
      authedSend("/api/v1/me/preferences", jsonInit("PUT", preferences), ignoreBody),
    createEvent: (event) =>
      authedSend("/api/v1/events", jsonInit("POST", toEventBody(event)), readJson<CalendarEvent>),
    updateEvent: (id, event) =>
      authedSend(`/api/v1/events/${encodeURIComponent(id)}`, jsonInit("PUT", toEventBody(event)), ignoreBody),
    deleteEvent: (id) => remove(`/api/v1/events/${encodeURIComponent(id)}`),
    createTransaction: (tx) =>
      authedSend("/api/v1/transactions", jsonInit("POST", toTransactionBody(tx)), readJson<Transaction>),
    updateTransaction: (id, tx) =>
      authedSend(
        `/api/v1/transactions/${encodeURIComponent(id)}`,
        jsonInit("PUT", toTransactionBody(tx)),
        ignoreBody,
      ),
    deleteTransaction: (id) => remove(`/api/v1/transactions/${encodeURIComponent(id)}`),
  };
}

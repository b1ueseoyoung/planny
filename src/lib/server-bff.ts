// 서버 전용 BFF 유틸: httpOnly 쿠키로 JWT를 관리하고 Spring Boot API(/api/v1/*)로 요청을 전달한다.
// 액세스 토큰이 만료(401)되면 리프레시 토큰으로 자동 갱신 후 한 번 더 시도한다.
import { cookies, headers } from "next/headers";
import { forwardedClientIpHeaders } from "@/lib/api/rate-limit";
import { tokenRefresher, type TokenPair } from "@/lib/bff/token-refresh";

export type { TokenPair };

export const ACCESS_COOKIE = "planny_access_token";
export const REFRESH_COOKIE = "planny_refresh_token";

export interface ServerUser {
  email: string;
  userName: string;
  budget: number;
}

export function getServerBaseUrl(): string | null {
  const url = process.env.PLANNY_SERVER_URL?.trim();
  if (!url) return null;
  return url.replace(/\/+$/, "");
}

function cookieBaseOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export async function setAuthCookies(tokens: TokenPair) {
  const store = await cookies();
  store.set(ACCESS_COOKIE, tokens.accessToken, cookieBaseOptions(Math.max(60, Math.floor(tokens.expiresIn))));
  store.set(
    REFRESH_COOKIE,
    tokens.refreshToken,
    cookieBaseOptions(Math.max(60, Math.floor(tokens.refreshTokenExpiresIn))),
  );
}

export async function clearAuthCookies() {
  const store = await cookies();
  store.delete(ACCESS_COOKIE);
  store.delete(REFRESH_COOKIE);
}

export async function readAuthCookies() {
  const store = await cookies();
  return {
    accessToken: store.get(ACCESS_COOKIE)?.value ?? null,
    refreshToken: store.get(REFRESH_COOKIE)?.value ?? null,
  };
}

/** Spring Boot Problem Details 응답에서 사용자에게 보여줄 메시지와 코드를 꺼낸다 */
export async function parseUpstreamError(response: Response): Promise<{
  status: number;
  code: string;
  detail: string;
  errors?: { field: string; message: string }[];
}> {
  try {
    const json = (await response.json()) as {
      code?: string;
      detail?: string;
      title?: string;
      errors?: { field: string; message: string }[];
    };
    return {
      status: response.status,
      code: json.code ?? "SERVER_ERROR",
      detail: json.detail ?? json.title ?? "요청을 처리하지 못했어요.",
      errors: json.errors,
    };
  } catch {
    return {
      status: response.status,
      code: "SERVER_ERROR",
      detail: "서버 응답을 읽지 못했어요.",
    };
  }
}

/** 모든 BFF 응답에 no-store를 붙인다(토큰·개인 데이터가 중간 캐시에 남지 않게). */
export function bffJson(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

type RefreshResult = { ok: true; tokens: TokenPair } | { ok: false; response: Response };

/**
 * 같은 리프레시 토큰의 갱신은 프로세스 안에서 한 번만 하고, 결과는 요청마다 각자의 쿠키에 설정한다.
 * 거절(400/401)일 때만 쿠키를 지우고 401, 일시 오류면 쿠키를 두고 502를 돌려준다.
 */
async function refreshSession(
  baseUrl: string,
  refreshToken: string,
  unauthorizedDetail: string,
): Promise<RefreshResult> {
  const outcome = await tokenRefresher.refresh(
    baseUrl,
    refreshToken,
    forwardedClientIpHeaders({ headers: await headers() }),
  );
  if (outcome.kind === "ok") {
    await setAuthCookies(outcome.tokens);
    return { ok: true, tokens: outcome.tokens };
  }
  if (outcome.kind === "rejected") {
    await clearAuthCookies();
    return { ok: false, response: bffJson({ code: "UNAUTHORIZED", detail: unauthorizedDetail }, 401) };
  }
  return {
    ok: false,
    response: bffJson({ code: "AUTH_REFRESH_UNAVAILABLE", detail: outcome.detail }, 502),
  };
}

/**
 * 인증이 필요한 Spring Boot API 호출.
 * - PLANNY_SERVER_URL이 없으면 503 응답을 돌려준다.
 * - 액세스 토큰이 없거나 401이면 리프레시 토큰으로 새 토큰을 받아 한 번 재시도한다.
 */
export async function bffFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const baseUrl = getServerBaseUrl();
  if (!baseUrl) {
    return bffJson(
      { code: "SERVER_NOT_CONFIGURED", detail: "서버 주소(PLANNY_SERVER_URL)가 설정되지 않았어요." },
      503,
    );
  }

  let { accessToken } = await readAuthCookies();
  const { refreshToken } = await readAuthCookies();

  if (!accessToken && refreshToken) {
    const refreshed = await refreshSession(baseUrl, refreshToken, "다시 로그인해 주세요.");
    if (!refreshed.ok) return refreshed.response;
    accessToken = refreshed.tokens.accessToken;
  }

  if (!accessToken) {
    return bffJson({ code: "UNAUTHORIZED", detail: "로그인이 필요해요." }, 401);
  }

  const doFetch = (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return fetch(`${baseUrl}${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  };

  let upstream: Response;
  try {
    upstream = await doFetch(accessToken);
  } catch {
    return bffJson({ code: "SERVER_UNREACHABLE", detail: "API 서버에 연결할 수 없어요." }, 502);
  }

  if (upstream.status === 401 && refreshToken) {
    const refreshed = await refreshSession(baseUrl, refreshToken, "세션이 만료됐어요. 다시 로그인해 주세요.");
    if (!refreshed.ok) return refreshed.response;
    try {
      upstream = await doFetch(refreshed.tokens.accessToken);
    } catch {
      return bffJson({ code: "SERVER_UNREACHABLE", detail: "API 서버에 연결할 수 없어요." }, 502);
    }
  }

  if (upstream.status === 204) {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}

// 서버 전용 BFF 유틸: httpOnly 쿠키로 JWT를 관리하고 Spring Boot API(/api/v1/*)로 요청을 전달한다.
// 액세스 토큰이 만료(401)되면 리프레시 토큰으로 자동 갱신 후 한 번 더 시도한다.
import { cookies } from "next/headers";

export const ACCESS_COOKIE = "planny_access_token";
export const REFRESH_COOKIE = "planny_refresh_token";

export interface TokenPair {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  refreshToken: string;
  refreshTokenExpiresIn: number;
}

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

async function refreshTokens(baseUrl: string, refreshToken: string): Promise<TokenPair | null> {
  try {
    const res = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const tokens = (await res.json()) as TokenPair;
    await setAuthCookies(tokens);
    return tokens;
  } catch {
    return null;
  }
}

/**
 * 인증이 필요한 Spring Boot API 호출.
 * - PLANNY_SERVER_URL이 없으면 503 응답을 돌려준다.
 * - 액세스 토큰이 없거나 401이면 리프레시 토큰으로 새 토큰을 받아 한 번 재시도한다.
 */
export async function bffFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const baseUrl = getServerBaseUrl();
  if (!baseUrl) {
    return Response.json(
      { code: "SERVER_NOT_CONFIGURED", detail: "서버 주소(PLANNY_SERVER_URL)가 설정되지 않았어요." },
      { status: 503 },
    );
  }

  let { accessToken } = await readAuthCookies();
  const { refreshToken } = await readAuthCookies();

  if (!accessToken && refreshToken) {
    const refreshed = await refreshTokens(baseUrl, refreshToken);
    if (refreshed) {
      accessToken = refreshed.accessToken;
    } else {
      await clearAuthCookies();
      return Response.json({ code: "UNAUTHORIZED", detail: "다시 로그인해 주세요." }, { status: 401 });
    }
  }

  if (!accessToken) {
    return Response.json({ code: "UNAUTHORIZED", detail: "로그인이 필요해요." }, { status: 401 });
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
    return Response.json({ code: "SERVER_UNREACHABLE", detail: "API 서버에 연결할 수 없어요." }, { status: 502 });
  }

  if (upstream.status === 401 && refreshToken) {
    const refreshed = await refreshTokens(baseUrl, refreshToken);
    if (refreshed) {
      try {
        upstream = await doFetch(refreshed.accessToken);
      } catch {
        return Response.json({ code: "SERVER_UNREACHABLE", detail: "API 서버에 연결할 수 없어요." }, { status: 502 });
      }
    } else {
      await clearAuthCookies();
      return Response.json({ code: "UNAUTHORIZED", detail: "세션이 만료됐어요. 다시 로그인해 주세요." }, { status: 401 });
    }
  }

  if (upstream.status === 204) {
    return new Response(null, { status: 204 });
  }

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: {
      "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
    },
  });
}

// 모바일 단일 비행(single-flight) 리프레시 토큰 갱신기.
// 동시에 여러 요청이 401을 받아도 /api/v1/auth/refresh는 한 번만 보내고,
// 로그아웃·탈퇴 도중 끝난 늦은 갱신 응답은 저장하지 않고 서버에서 즉시 폐기한다.
// 어떤 경로에서도 토큰 원문을 로그로 출력하지 않는다.

import { timedFetch } from "../api/fetch-with-timeout";
import type { AuthTokens, SecureTokenStore } from "./token-store";

export type RefreshOutcome =
  | { kind: "ok"; tokens: AuthTokens }
  /** 서버가 토큰을 거절함(400/401) 또는 로그아웃으로 무효화됨 */
  | { kind: "rejected" }
  /** 네트워크 오류·5xx·429·잘못된 응답: 저장된 토큰을 지우지 않고 나중에 다시 시도한다 */
  | { kind: "transient" };

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SingleFlightRefresherOptions {
  baseUrl: string;
  tokenStore: SecureTokenStore;
  fetchImpl?: FetchLike;
}

export interface SingleFlightRefresher {
  refresh(failedAccessToken?: string): Promise<RefreshOutcome>;
  /** 로그아웃·탈퇴·새 로그인 시 진행 중인 갱신이 세션을 되살리지 못하게 세대를 올린다 */
  invalidate(): void;
}

export function isAuthTokenResponse(value: unknown): value is AuthTokens {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.accessToken === "string" &&
    v.accessToken.length > 0 &&
    typeof v.refreshToken === "string" &&
    v.refreshToken.length > 0
  );
}

export function createSingleFlightRefresher(options: SingleFlightRefresherOptions): SingleFlightRefresher {
  const { baseUrl, tokenStore } = options;
  const doFetch: FetchLike = options.fetchImpl ?? timedFetch;

  let epoch = 0;
  let inFlight: Promise<RefreshOutcome> | null = null;

  async function revokeOrphanedToken(refreshToken: string): Promise<void> {
    try {
      await doFetch(`${baseUrl}/api/v1/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // 폐기 요청이 실패해도 새 토큰은 기기 저장소에 쓰지 않는다.
    }
  }

  function invalidate(): void {
    epoch += 1;
    inFlight = null;
  }

  function refresh(failedAccessToken?: string): Promise<RefreshOutcome> {
    if (inFlight) return inFlight;

    const myEpoch = epoch;
    const task = (async (): Promise<RefreshOutcome> => {
      let current: AuthTokens | null;
      try {
        current = await tokenStore.read();
      } catch {
        return { kind: "transient" };
      }

      if (myEpoch !== epoch) return { kind: "rejected" };
      if (!current?.refreshToken) return { kind: "rejected" };

      // 직전에 다른 요청이 이미 새 액세스 토큰으로 교체했다면 중복 갱신 없이 바로 돌려준다.
      if (failedAccessToken && current.accessToken && current.accessToken !== failedAccessToken) {
        return { kind: "ok", tokens: current };
      }

      let res: Response;
      try {
        res = await doFetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: current.refreshToken }),
        });
      } catch {
        return { kind: "transient" };
      }

      if (res.status === 400 || res.status === 401) {
        if (myEpoch === epoch) {
          await tokenStore.clear().catch(() => undefined);
        }
        return { kind: "rejected" };
      }

      if (!res.ok) {
        return { kind: "transient" };
      }

      const json: unknown = await res.json().catch(() => null);
      if (!isAuthTokenResponse(json)) {
        return { kind: "transient" };
      }

      const next: AuthTokens = {
        accessToken: json.accessToken,
        refreshToken: json.refreshToken,
      };

      if (myEpoch !== epoch) {
        // 갱신 도중 로그아웃·탈퇴됐다면 방금 발급된 토큰을 서버에서 폐기하고 저장하지 않는다.
        await revokeOrphanedToken(next.refreshToken);
        return { kind: "rejected" };
      }

      try {
        await tokenStore.save(next);
      } catch {
        return { kind: "transient" };
      }

      return { kind: "ok", tokens: next };
    })();

    inFlight = task;
    void task.finally(() => {
      if (inFlight === task) {
        inFlight = null;
      }
    });

    return task;
  }

  return { refresh, invalidate };
}

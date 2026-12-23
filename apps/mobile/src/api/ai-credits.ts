// 모바일 설정 화면용 계정별 AI 크레딧 조회기 (GET /api/v1/me/ai-usage).
// 로그인한 사용자의 Bearer 토큰으로 Spring 서버에 직접 조회하고, 401이면 1회 갱신 후 재시도한다.
import type { FetchLike, SingleFlightRefresher } from "../auth/token-refresher";
import type { SecureTokenStore } from "../auth/token-store";
import { normalizeApiBaseUrl } from "./mobile-api";

export interface MobileAiCreditSummary {
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyRemaining: number;
  resetDate: string;
  dailyPredictLimit: number;
  dailyPredictUsed: number;
  dailyPredictRemaining: number;
}

export interface MobileAiCreditsOptions {
  apiBaseUrl: string | null | undefined;
  tokenStore: SecureTokenStore;
  refresher?: SingleFlightRefresher | null;
  fetchImpl?: FetchLike;
}

function isCreditSummary(value: unknown): value is MobileAiCreditSummary {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.monthlyLimit === "number" &&
    typeof v.monthlyUsed === "number" &&
    typeof v.monthlyRemaining === "number" &&
    typeof v.resetDate === "string" &&
    typeof v.dailyPredictLimit === "number" &&
    typeof v.dailyPredictUsed === "number" &&
    typeof v.dailyPredictRemaining === "number"
  );
}

export function createMobileAiCreditsFetcher(options: MobileAiCreditsOptions) {
  const apiBaseUrl = normalizeApiBaseUrl(options.apiBaseUrl);
  const { tokenStore, refresher = null } = options;
  const doFetch: FetchLike = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  async function requestSummary(accessToken: string): Promise<Response> {
    return doFetch(`${apiBaseUrl}/api/v1/me/ai-usage`, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }

  return async function fetchCredits(): Promise<MobileAiCreditSummary | null> {
    if (!apiBaseUrl) return null;
    const tokens = await tokenStore.read().catch(() => null);
    if (!tokens) return null;

    let accessToken = tokens.accessToken;
    if (!accessToken && refresher) {
      const refreshed = await refresher.refresh();
      if (refreshed.kind !== "ok") return null;
      accessToken = refreshed.tokens.accessToken;
    }

    let res: Response;
    try {
      res = await requestSummary(accessToken);
    } catch {
      return null;
    }

    if (res.status === 401 && refresher) {
      const refreshed = await refresher.refresh(accessToken);
      if (refreshed.kind === "ok") {
        try {
          res = await requestSummary(refreshed.tokens.accessToken);
        } catch {
          return null;
        }
      }
    }

    if (!res.ok) return null;
    const json: unknown = await res.json().catch(() => null);
    return isCreditSummary(json) ? json : null;
  };
}

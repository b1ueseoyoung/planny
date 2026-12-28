// 모바일 AI 소비 코칭 요약 클라이언트 (POST /api/insights/summary).
// - 사용자가 직접 코칭 버튼을 눌렀을 때만 호출해 불필요한 크레딧 차감을 막는다.
// - 비로그인 또는 EXPO_PUBLIC_AI_URL 미설정 시 서버 전송 없이 기기 내 기본 규칙 요약을 돌려준다.

import type { FetchLike, SingleFlightRefresher } from "../auth/token-refresher";
import type { SecureTokenStore } from "../auth/token-store";
import type { MobileAiCreditSummary } from "./ai-credits";
import { timedFetch } from "./fetch-with-timeout";
import { normalizeApiBaseUrl } from "./mobile-api";

export interface MobileInsightsCoachRequest {
  days: number;
  total: number;
  previousTotal: number;
  topCategories: { label: string; amount: number; sharePercent: number }[];
  monthPaceDiff: number | null;
  accuracyScore: number | null;
  fallbackNarrative: string;
}

export interface MobileInsightsCoachResponse {
  summary: string;
  source: "ai" | "rules";
  notice: string | null;
  credits?: MobileAiCreditSummary;
}

export interface MobileInsightsCoachOptions {
  aiBaseUrl: string | null | undefined;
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

function localFallback(fallbackNarrative: string, notice: string): MobileInsightsCoachResponse {
  return {
    summary: fallbackNarrative,
    source: "rules",
    notice,
  };
}

export function createMobileInsightsCoach(options: MobileInsightsCoachOptions) {
  const aiBaseUrl = normalizeApiBaseUrl(options.aiBaseUrl);
  const { tokenStore, refresher = null } = options;
  const doFetch: FetchLike = options.fetchImpl ?? timedFetch;

  async function postSummary(req: MobileInsightsCoachRequest, accessToken: string): Promise<Response> {
    return doFetch(`${aiBaseUrl}/api/insights/summary`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(req),
    });
  }

  return async function fetchCoaching(
    req: MobileInsightsCoachRequest,
    authenticated: boolean,
  ): Promise<MobileInsightsCoachResponse> {
    if (!authenticated) {
      return localFallback(
        req.fallbackNarrative,
        "로그인하지 않은 상태라 서버 전송 없이 기기 안에서 규칙 요약을 보여드려요",
      );
    }

    if (!aiBaseUrl) {
      return localFallback(
        req.fallbackNarrative,
        "AI 서버 주소가 설정되지 않아 기본 규칙 요약을 보여드려요",
      );
    }

    const tokens = await tokenStore.read().catch(() => null);
    if (!tokens) {
      return localFallback(req.fallbackNarrative, "로그인 정보가 없어 기본 규칙 요약을 보여드려요");
    }

    let accessToken = tokens.accessToken;
    if (!accessToken && refresher) {
      const refreshed = await refresher.refresh();
      if (refreshed.kind !== "ok") {
        return localFallback(req.fallbackNarrative, "토큰을 갱신하지 못해 기본 규칙 요약을 보여드려요");
      }
      accessToken = refreshed.tokens.accessToken;
    }

    let res: Response;
    try {
      res = await postSummary(req, accessToken);
    } catch {
      return localFallback(req.fallbackNarrative, "AI 서버에 연결하지 못해 기본 규칙 요약을 보여드려요");
    }

    if (res.status === 401 && refresher) {
      const refreshed = await refresher.refresh(accessToken);
      if (refreshed.kind === "ok") {
        try {
          res = await postSummary(req, refreshed.tokens.accessToken);
        } catch {
          return localFallback(req.fallbackNarrative, "AI 서버에 연결하지 못해 기본 규칙 요약을 보여드려요");
        }
      }
    }

    if (!res.ok) {
      return localFallback(
        req.fallbackNarrative,
        res.status === 401
          ? "로그인 인증을 확인하지 못해 기본 규칙 요약을 보여드려요"
          : "AI 서버가 잠시 응답하지 않아 기본 규칙 요약을 보여드려요",
      );
    }

    const json: unknown = await res.json().catch(() => null);
    if (!json || typeof json !== "object") {
      return localFallback(req.fallbackNarrative, "AI 코칭 응답을 읽지 못해 기본 규칙 요약을 보여드려요");
    }
    const raw = json as { summary?: unknown; source?: unknown; notice?: unknown; credits?: unknown };
    if (typeof raw.summary !== "string" || (raw.source !== "ai" && raw.source !== "rules")) {
      return localFallback(req.fallbackNarrative, "AI 코칭 응답을 읽지 못해 기본 규칙 요약을 보여드려요");
    }
    return {
      summary: raw.summary,
      source: raw.source,
      notice: typeof raw.notice === "string" ? raw.notice : null,
      ...(isCreditSummary(raw.credits) ? { credits: raw.credits } : {}),
    };
  };
}

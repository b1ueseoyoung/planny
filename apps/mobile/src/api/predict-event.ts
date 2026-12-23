// 모바일 일정 예상 지출 예측기.
// - 로그인한 사용자(+ EXPO_PUBLIC_AI_URL 설정)만 Next AI API(/api/predict)에 Bearer 토큰으로 요청한다.
// - 비로그인 사용자거나 AI 서버에 닿지 못하면 기기 안에서 @planny/core/predict/mock 규칙 기반 예측을 바로 실행한다.

import { mockPredict } from "@planny/core/predict/mock";
import type { PredictRequest, PredictResponse } from "@planny/core/types";
import type { FetchLike, SingleFlightRefresher } from "../auth/token-refresher";
import type { SecureTokenStore } from "../auth/token-store";
import { timedFetch } from "./fetch-with-timeout";
import { normalizeApiBaseUrl } from "./mobile-api";

export interface MobilePredictorOptions {
  /** Next.js 웹/AI 서버 주소 (예: https://planny.example). 비어 있으면 기기 규칙 예측만 사용한다 */
  aiBaseUrl: string | null | undefined;
  tokenStore: SecureTokenStore;
  refresher?: SingleFlightRefresher | null;
  fetchImpl?: FetchLike;
}

function isPredictResponse(value: unknown): value is PredictResponse {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.prediction === "object" &&
    v.prediction !== null &&
    (v.source === "ai" || v.source === "mock")
  );
}

function localRuleResponse(req: PredictRequest, notice: string): PredictResponse {
  return {
    prediction: mockPredict(req),
    source: "mock",
    notice,
  };
}

export function createMobilePredictor(options: MobilePredictorOptions) {
  const aiBaseUrl = normalizeApiBaseUrl(options.aiBaseUrl);
  const { tokenStore, refresher = null } = options;
  const doFetch: FetchLike = options.fetchImpl ?? timedFetch;

  async function callAi(req: PredictRequest, accessToken: string): Promise<Response> {
    return doFetch(`${aiBaseUrl}/api/predict`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(req),
    });
  }

  return async function predict(req: PredictRequest, authenticated: boolean): Promise<PredictResponse> {
    if (!authenticated) {
      return localRuleResponse(
        req,
        "지난 기록과 평균값으로 예상했어요. 로그인하면 AI가 예상해요.",
      );
    }

    if (!aiBaseUrl) {
      return localRuleResponse(
        req,
        "AI 서버 주소가 설정되지 않아 기기 안에서 규칙 기반으로 예측했어요.",
      );
    }

    const tokens = await tokenStore.read().catch(() => null);
    if (!tokens) {
      return localRuleResponse(
        req,
        "로그인 정보가 없어 기기 안에서 규칙 기반으로 예측했어요.",
      );
    }

    let accessToken = tokens.accessToken;
    if (!accessToken && refresher) {
      const refreshed = await refresher.refresh();
      if (refreshed.kind !== "ok") {
        return localRuleResponse(req, "토큰을 갱신하지 못해 기기 안에서 규칙 기반으로 예측했어요.");
      }
      accessToken = refreshed.tokens.accessToken;
    }

    let res: Response;
    try {
      res = await callAi(req, accessToken);
    } catch {
      return localRuleResponse(req, "AI 서버에 연결하지 못해 기기 안에서 규칙 기반으로 예측했어요.");
    }

    if (res.status === 401 && refresher) {
      const refreshed = await refresher.refresh(accessToken);
      if (refreshed.kind === "ok") {
        try {
          res = await callAi(req, refreshed.tokens.accessToken);
        } catch {
          return localRuleResponse(req, "AI 서버에 연결하지 못해 기기 안에서 규칙 기반으로 예측했어요.");
        }
      }
    }

    if (!res.ok) {
      return localRuleResponse(
        req,
        res.status === 401
          ? "로그인 인증을 확인하지 못해 기기 안에서 규칙 기반으로 예측했어요."
          : "AI 서버가 잠시 응답하지 않아 기기 안에서 규칙 기반으로 예측했어요.",
      );
    }

    const json: unknown = await res.json().catch(() => null);
    if (!isPredictResponse(json)) {
      return localRuleResponse(req, "AI 응답을 읽지 못해 기기 안에서 규칙 기반으로 예측했어요.");
    }
    return json;
  };
}

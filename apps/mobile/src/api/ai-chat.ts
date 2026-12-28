// 모바일 AI 소비·일정 질문 클라이언트.
// - 비로그인 또는 EXPO_PUBLIC_AI_URL 미설정 시 서버로 데이터를 보내지 않고 기기 안에서 @planny/core 규칙 분석으로 답한다.
// - 로그인 + AI 서버 설정 시 Bearer 토큰으로 /api/chat을 호출하고, 401이면 1회 갱신 후 재시도한다.

import {
  answerQuestion,
  buildCreateEventAnswer,
  extractCreateEventText,
} from "@planny/core/assistant/engine";
import type { ChatRequest, ChatResponse } from "@planny/core/assistant/types";
import { buildHistorySummary } from "@planny/core/history";
import { estimateCosts } from "@planny/core/predict/estimate";
import { understandByRules } from "@planny/core/predict/rules";
import type { FetchLike, SingleFlightRefresher } from "../auth/token-refresher";
import type { SecureTokenStore } from "../auth/token-store";
import type { MobileAiCreditSummary } from "./ai-credits";
import { timedFetch } from "./fetch-with-timeout";
import { normalizeApiBaseUrl } from "./mobile-api";

export interface MobileChatResponse extends ChatResponse {
  credits?: MobileAiCreditSummary;
}

export interface MobileChatClientOptions {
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

function isChatResponse(value: unknown): value is MobileChatResponse {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.reply === "string" &&
    typeof v.intent === "string" &&
    (v.source === "ai" || v.source === "rules") &&
    Array.isArray(v.links) &&
    Array.isArray(v.followUps)
  );
}

export function answerMobileChatLocally(req: ChatRequest, notice: string): MobileChatResponse {
  const ctx = {
    data: req.data,
    today: req.today,
    fixedExpenses: req.fixedExpenses,
    monthlyBudgets: req.monthlyBudgets,
    savedGoals: req.savedGoals,
    excludedCategories: req.excludedCategories,
    dailyBaseline: req.dailyBaseline,
  };
  const eventText = extractCreateEventText(req.question);
  if (eventText) {
    const hist = buildHistorySummary(req.data, req.today, req.dailyBaseline);
    const prediction = estimateCosts(
      understandByRules({ text: eventText, defaultDate: req.today, today: req.today, history: hist }),
      hist,
      "rules",
    );
    const built = buildCreateEventAnswer(prediction, "mock", ctx);
    return {
      reply: built.reply,
      intent: built.intent,
      source: "rules",
      notice,
      links: built.links,
      followUps: built.followUps,
      suggestedEvent: built.suggestedEvent,
    };
  }

  const computed = answerQuestion(req.question, ctx);
  return {
    reply: computed.reply,
    intent: computed.intent,
    source: "rules",
    notice,
    links: computed.links,
    followUps: computed.followUps,
  };
}

export function createMobileChatClient(options: MobileChatClientOptions) {
  const aiBaseUrl = normalizeApiBaseUrl(options.aiBaseUrl);
  const { tokenStore, refresher = null } = options;
  const doFetch: FetchLike = options.fetchImpl ?? timedFetch;

  async function postChat(req: ChatRequest, accessToken: string): Promise<Response> {
    return doFetch(`${aiBaseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(req),
    });
  }

  return async function askChat(req: ChatRequest, authenticated: boolean): Promise<MobileChatResponse> {
    if (!authenticated) {
      return answerMobileChatLocally(
        req,
        "로그인하지 않은 상태라 서버 전송 없이 기기 안에서 규칙 분석으로 답했어요",
      );
    }

    if (!aiBaseUrl) {
      return answerMobileChatLocally(
        req,
        "AI 서버 주소가 설정되지 않아 기기 안에서 규칙 분석으로 답했어요",
      );
    }

    const tokens = await tokenStore.read().catch(() => null);
    if (!tokens) {
      return answerMobileChatLocally(req, "로그인 정보가 없어 기기 안에서 규칙 분석으로 답했어요");
    }

    let accessToken = tokens.accessToken;
    if (!accessToken && refresher) {
      const refreshed = await refresher.refresh();
      if (refreshed.kind !== "ok") {
        return answerMobileChatLocally(req, "토큰을 갱신하지 못해 기기 안에서 규칙 분석으로 답했어요");
      }
      accessToken = refreshed.tokens.accessToken;
    }

    let res: Response;
    try {
      res = await postChat(req, accessToken);
    } catch {
      return answerMobileChatLocally(req, "AI 서버에 연결하지 못해 기기 안에서 규칙 분석으로 답했어요");
    }

    if (res.status === 401 && refresher) {
      const refreshed = await refresher.refresh(accessToken);
      if (refreshed.kind === "ok") {
        try {
          res = await postChat(req, refreshed.tokens.accessToken);
        } catch {
          return answerMobileChatLocally(req, "AI 서버에 연결하지 못해 기기 안에서 규칙 분석으로 답했어요");
        }
      }
    }

    if (!res.ok) {
      return answerMobileChatLocally(
        req,
        res.status === 401
          ? "로그인 인증을 확인하지 못해 기기 안에서 규칙 분석으로 답했어요"
          : "AI 서버가 잠시 응답하지 않아 기기 안에서 규칙 분석으로 답했어요",
      );
    }

    const json: unknown = await res.json().catch(() => null);
    if (!isChatResponse(json)) {
      return answerMobileChatLocally(req, "AI 응답을 읽지 못해 기기 안에서 규칙 분석으로 답했어요");
    }
    const raw = json as MobileChatResponse & { credits?: unknown };
    return {
      reply: raw.reply,
      intent: raw.intent,
      source: raw.source,
      notice: raw.notice ?? null,
      links: raw.links,
      followUps: raw.followUps,
      suggestedEvent: raw.suggestedEvent,
      ...(isCreditSummary(raw.credits) ? { credits: raw.credits } : {}),
    };
  };
}

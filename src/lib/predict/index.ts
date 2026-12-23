// 서버 전용: 일정 예측 진입점.
// 1) 문장 이해: OpenAI · Gemini · Claude · 규칙 중 하나 (AI_PROVIDER로 고르거나, 키가 있는 쪽을 자동으로)
// 2) 금액: estimate.ts가 내 기록 우선으로 정한다 (계산은 코드)
import type { PredictRequest, PredictResponse } from "@planny/core/types";
import type { UnderstoodEvent, Understander } from "@planny/core/predict/types";
import { understandByRules } from "@planny/core/predict/rules";
import { understandWithOpenAi } from "./openai";
import { understandWithGemini } from "./gemini";
import { understandWithClaude } from "./claude";
import { estimateCosts } from "@planny/core/predict/estimate";
import { logAiFailure } from "../api/log-ai-error";

export interface PredictStatus {
  activeProvider: Understander;
  configured: {
    openai: boolean;
    gemini: boolean;
    claude: boolean;
  };
  forcedProvider: Understander | null;
}

export function getPredictStatus(): PredictStatus {
  const chosen = process.env.AI_PROVIDER?.trim().toLowerCase();
  const forcedProvider: Understander | null =
    chosen === "openai" || chosen === "gemini" || chosen === "claude" || chosen === "rules" ? chosen : null;
  const configured = {
    openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
    gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
    claude: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
  };
  const activeProvider: Understander =
    forcedProvider === "rules"
      ? "rules"
      : forcedProvider === "openai"
        ? configured.openai
          ? "openai"
          : "rules"
        : forcedProvider === "gemini"
          ? configured.gemini
            ? "gemini"
            : "rules"
          : forcedProvider === "claude"
            ? configured.claude
              ? "claude"
              : "rules"
            : configured.openai
              ? "openai"
              : configured.gemini
                ? "gemini"
                : configured.claude
                  ? "claude"
                  : "rules";
  return { activeProvider, configured, forcedProvider };
}

function pickUnderstander(): Understander {
  return getPredictStatus().activeProvider;
}

/** 무료·유료 AI가 붐비거나(503) 한도를 넘었거나(429) 시간이 초과된 경우 */
function isBusy(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("name" in error && (error.name === "AbortError" || error.name === "TimeoutError")) return true;
  return "status" in error && (error.status === 429 || error.status === 503);
}

export interface AiOptions {
  /** 실제로 AI를 부르기 직전에 한 번 묻는다. false면 AI 없이 규칙 결과를 돌려준다(요청 제한·크레딧·비로그인 차단용). */
  allowAi?: () => boolean | Promise<boolean>;
  /** allowAi가 거절했을 때 표시할 안내 문구 (미지정 시 기본 한도 초과 문구 사용) */
  deniedNotice?: string;
  /** allowAi 실행 뒤 결정되는 동적 거절 안내 문구 (예: 월간 크레딧 소진·초기화 날짜 안내) */
  getDeniedNotice?: () => string | undefined;
  /** AI 호출이 실패해 규칙으로 대체될 때 선차감한 크레딧을 환불하기 위한 훅 */
  onAiFailed?: () => void | Promise<void>;
}

export async function predictEvent(req: PredictRequest, options: AiOptions = {}): Promise<PredictResponse> {
  const understander = pickUnderstander();

  if (understander === "rules") {
    return {
      prediction: estimateCosts(understandByRules(req), req.history, "rules"),
      source: "mock",
      notice:
        "AI 키가 없어 규칙 기반으로 예측했어요. .env.local에 OPENAI_API_KEY 또는 GEMINI_API_KEY를 넣으면 AI가 문장을 이해해요",
    };
  }

  if (options.allowAi && !(await options.allowAi())) {
    return {
      prediction: estimateCosts(understandByRules(req), req.history, "rules"),
      source: "mock",
      notice:
        options.getDeniedNotice?.() ??
        options.deniedNotice ??
        "AI 사용 한도를 넘어 규칙 기반으로 예측했어요. 잠시 뒤 다시 해 보세요",
    };
  }

  try {
    const understood: UnderstoodEvent =
      understander === "openai"
        ? await understandWithOpenAi(req)
        : understander === "gemini"
          ? await understandWithGemini(req)
          : await understandWithClaude(req);
    return { prediction: estimateCosts(understood, req.history, understander), source: "ai", notice: null };
  } catch (error) {
    logAiFailure("predict", error);
    await options.onAiFailed?.();
    return {
      prediction: estimateCosts(understandByRules(req), req.history, "rules"),
      source: "mock",
      notice: isBusy(error)
        ? "지금 AI가 붐비거나 사용 한도를 넘어서 규칙 기반으로 예측했어요. 잠시 뒤 다시 해 보세요"
        : "AI 예측에 실패해서 규칙 기반으로 예측했어요",
    };
  }
}

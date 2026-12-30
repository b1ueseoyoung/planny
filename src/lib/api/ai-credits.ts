// 서버 전용: Spring Boot 계정별 AI 크레딧(월 30회)·일정 예상 일일 한도(20회) 차감·환불 클라이언트.
// 실제 AI 모델 호출 직전에만 차감하고, AI 호출이 실패해 규칙으로 대체되면 즉시 환불한다.
import { aiAllowanceFor } from "./rate-limit";
import type { AccessTokenCheck } from "./verify-access-token";
import { getServerBaseUrl } from "@/lib/server-bff";
import { logAiFailure } from "./log-ai-error";

export type AiCreditFeature = "chat" | "insights" | "receipt" | "parse_expense" | "predict";

export interface AiCreditSummary {
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyRemaining: number;
  resetDate: string;
  dailyPredictLimit: number;
  dailyPredictUsed: number;
  dailyPredictRemaining: number;
}

interface ConsumeResponse {
  allowed: boolean;
  usageId: string | null;
  summary: AiCreditSummary;
}

const CREDIT_TIMEOUT_MS = 4_000;

function bffSecretHeader(): Record<string, string> {
  const secret =
    process.env.PLANNY_BFF_SECRET?.trim() ||
    process.env.PLANNY_AUTH_RATE_LIMIT_BFF_SECRET?.trim() ||
    process.env.PLANNY_AUTH_BFF_SECRET?.trim();
  return secret ? { "X-Planny-Bff-Secret": secret } : {};
}

function isSummary(raw: unknown): raw is AiCreditSummary {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.monthlyLimit === "number" &&
    typeof obj.monthlyUsed === "number" &&
    typeof obj.monthlyRemaining === "number" &&
    typeof obj.resetDate === "string" &&
    typeof obj.dailyPredictLimit === "number" &&
    typeof obj.dailyPredictUsed === "number" &&
    typeof obj.dailyPredictRemaining === "number"
  );
}

function deniedNoticeFor(feature: AiCreditFeature, summary: AiCreditSummary): string {
  if (feature === "predict") {
    return `오늘 AI 일정 예상 한도(${summary.dailyPredictLimit}회)를 모두 사용했어요. 내일 다시 채워지며, 지금은 규칙 기반으로 예측했어요`;
  }
  return `이번 달 AI 크레딧(${summary.monthlyLimit}회)을 모두 사용했어요. ${summary.resetDate}에 다시 채워지며, 지금은 규칙 분석으로 답했어요`;
}

export interface AccountAiGuardOptions {
  request: Request;
  auth: AccessTokenCheck;
  feature: AiCreditFeature;
  /** 테스트에서 주입할 수 있는 IP 한도 검사 함수 */
  ipAllow?: () => boolean;
  /** 테스트에서 주입할 수 있는 fetch 구현 */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  /** 테스트에서 주입할 수 있는 Spring 서버 주소 */
  baseUrl?: string | null;
}

export interface AccountAiGuard {
  allowAi: () => Promise<boolean>;
  onAiFailed: () => Promise<void>;
  getDeniedNotice: () => string | undefined;
  getSummary: () => AiCreditSummary | null;
}

/**
 * 한 요청 안에서 IP/전체 한도와 Spring DB 계정별 크레딧을 함께 검사하고,
 * AI 호출 실패 시 차감한 크레딧을 자동으로 환불하는 가드를 만든다.
 */
export function createAccountAiGuard(options: AccountAiGuardOptions): AccountAiGuard {
  const ipAllow = options.ipAllow ?? aiAllowanceFor(options.request);
  const doFetch = options.fetchImpl ?? ((input: string, init?: RequestInit) => globalThis.fetch(input, init));
  const baseUrl = options.baseUrl !== undefined ? options.baseUrl : getServerBaseUrl();

  let evaluated = false;
  let allowedResult = false;
  let usageId: string | null = null;
  let latestSummary: AiCreditSummary | null = null;
  let deniedNotice: string | undefined;

  async function allowAi(): Promise<boolean> {
    if (evaluated) return allowedResult;
    evaluated = true;

    if (!ipAllow()) {
      allowedResult = false;
      return false;
    }

    if (options.auth.status !== "authenticated" || !baseUrl) {
      allowedResult = true;
      return true;
    }

    try {
      const res = await doFetch(`${baseUrl}/api/v1/me/ai-usage/consume`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.auth.accessToken}`,
          "Content-Type": "application/json",
          ...bffSecretHeader(),
        },
        body: JSON.stringify({ feature: options.feature }),
        cache: "no-store",
        signal: AbortSignal.timeout(CREDIT_TIMEOUT_MS),
      });

      if (res.status === 401 || res.status === 403) {
        deniedNotice = "계정 인증을 확인하지 못해 규칙 분석으로 답했어요";
        allowedResult = false;
        return false;
      }

      if (!res.ok) {
        // Spring 일시 장애 시 IP 한도로 보호하며 기능은 계속 동작하게 둔다
        logAiFailure(`ai-credits:consume:${res.status}`, new Error(`HTTP ${res.status}`));
        allowedResult = true;
        return true;
      }

      const payload = (await res.json()) as Partial<ConsumeResponse>;
      if (isSummary(payload.summary)) {
        latestSummary = payload.summary;
      }
      if (payload.allowed === false) {
        if (latestSummary) {
          deniedNotice = deniedNoticeFor(options.feature, latestSummary);
        }
        allowedResult = false;
        return false;
      }
      if (typeof payload.usageId === "string" && payload.usageId.length > 0) {
        usageId = payload.usageId;
      }
      allowedResult = true;
      return true;
    } catch (error) {
      logAiFailure("ai-credits:consume", error);
      allowedResult = true;
      return true;
    }
  }

  async function onAiFailed(): Promise<void> {
    if (!usageId || options.auth.status !== "authenticated" || !baseUrl) return;
    const idToRefund = usageId;
    usageId = null;
    try {
      const res = await doFetch(`${baseUrl}/api/v1/me/ai-usage/refund`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.auth.accessToken}`,
          "Content-Type": "application/json",
          ...bffSecretHeader(),
        },
        body: JSON.stringify({ usageId: idToRefund }),
        cache: "no-store",
        signal: AbortSignal.timeout(CREDIT_TIMEOUT_MS),
      });
      if (res.ok) {
        const refundedSummary: unknown = await res.json();
        if (isSummary(refundedSummary)) {
          latestSummary = refundedSummary;
        }
      }
    } catch (error) {
      logAiFailure("ai-credits:refund", error);
    }
  }

  return {
    allowAi,
    onAiFailed,
    getDeniedNotice: () => deniedNotice,
    getSummary: () => latestSummary,
  };
}

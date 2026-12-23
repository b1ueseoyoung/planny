// 서버 전용: 집계된 소비 지표만 받아 AI가 2문장 이내의 맞춤 소비 코칭을 작성한다.
// 개인 식별 정보나 사용처 목록은 전혀 받지 않고, 카테고리별 합계·비율·전월 비교 수치만 사용한다.
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import * as z from "zod/v4";
import { callOpenAiText } from "./ai/openai";
import { getPredictStatus } from "./predict";
import { logAiFailure } from "./api/log-ai-error";

export const MAX_INSIGHTS_BODY_BYTES = 16 * 1024;
const TIMEOUT_MS = 12_000;
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"];
const CLAUDE_MODEL = "claude-opus-5-5";

export const InsightsAiRequestSchema = z.object({
  days: z.number().int().min(1).max(365),
  total: z.number().finite().min(0).max(1_000_000_000),
  previousTotal: z.number().finite().min(0).max(1_000_000_000),
  topCategories: z
    .array(
      z.object({
        label: z.string().min(1).max(40),
        amount: z.number().finite().min(0).max(1_000_000_000),
        sharePercent: z.number().int().min(0).max(100),
      }),
    )
    .max(5),
  monthPaceDiff: z.number().finite().min(-1_000_000_000).max(1_000_000_000).nullable().optional(),
  accuracyScore: z.number().int().min(0).max(100).nullable().optional(),
  fallbackNarrative: z.string().trim().min(1).max(500),
});

export type InsightsAiRequest = z.infer<typeof InsightsAiRequestSchema>;

export interface InsightsAiResponse {
  summary: string;
  source: "ai" | "rules";
  notice: string | null;
}

const INSIGHTS_SYSTEM_PROMPT = `너는 한국 개인 소비 관리 앱 'Planny'의 소비 코치야.
아래 규칙을 지켜서 집계된 수치만 바탕으로 따뜻하고 실질적인 코칭을 2문장 이내의 한국어 해요체로 써 줘.
1. 제공된 숫자(금액·비율·정확도)만 사용하고 절대 새로운 금액을 계산하거나 지어내지 마.
2. 가장 비중이 큰 카테고리나 전월 대비 변화 포인트를 짚고, 바로 실천할 수 있는 짧은 행동 제안을 1개 덧붙여.
3. 마크다운 기호(*, #, -) 없이 평문으로 써.`;

export function parseInsightsAiRequest(
  body: unknown,
): { ok: true; data: InsightsAiRequest } | { ok: false; errors: { field: string; message: string }[] } {
  const result = InsightsAiRequestSchema.safeParse(body);
  if (result.success) return { ok: true, data: result.data };
  return {
    ok: false,
    errors: result.error.issues.slice(0, 10).map((issue) => ({
      field: issue.path.join(".") || "(본문)",
      message: issue.message,
    })),
  };
}

function buildInsightsPrompt(req: InsightsAiRequest): string {
  return `집계된 소비 지표: ${JSON.stringify({
    days: req.days,
    total: req.total,
    previousTotal: req.previousTotal,
    topCategories: req.topCategories,
    monthPaceDiff: req.monthPaceDiff ?? null,
    accuracyScore: req.accuracyScore ?? null,
  })}\n기본 요약: ${req.fallbackNarrative}`;
}

export async function generateAiInsightsSummary(
  req: InsightsAiRequest,
  options: {
    allowAi?: () => boolean | Promise<boolean>;
    deniedNotice?: string;
    getDeniedNotice?: () => string | undefined;
    onAiFailed?: () => void | Promise<void>;
  } = {},
): Promise<InsightsAiResponse> {
  const { activeProvider } = getPredictStatus();
  if (activeProvider === "rules") {
    return {
      summary: req.fallbackNarrative,
      source: "rules",
      notice:
        "AI 키가 없어 규칙 요약을 보여드려요. .env.local에 OPENAI_API_KEY 또는 GEMINI_API_KEY를 넣으면 AI 코칭을 받을 수 있어요",
    };
  }

  if (options.allowAi && !(await options.allowAi())) {
    return {
      summary: req.fallbackNarrative,
      source: "rules",
      notice: options.getDeniedNotice?.() ?? options.deniedNotice ?? "AI 사용 한도를 넘어 규칙 요약을 보여드려요",
    };
  }

  const prompt = buildInsightsPrompt(req);

  try {
    if (activeProvider === "openai") {
      const text = await callOpenAiText({
        system: INSIGHTS_SYSTEM_PROMPT,
        prompt,
        maxCompletionTokens: 280,
        temperature: 0.35,
        timeoutMs: TIMEOUT_MS,
      });
      if (text.length >= 10) {
        return { summary: text.slice(0, 500), source: "ai", notice: null };
      }
      throw new Error("OpenAI 코칭 응답이 비어 있어요");
    }

    if (activeProvider === "gemini") {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const chosen = process.env.GEMINI_MODEL?.trim();
      const models = chosen ? [chosen, ...GEMINI_MODELS.filter((m) => m !== chosen)] : GEMINI_MODELS;
      for (const model of models) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              systemInstruction: INSIGHTS_SYSTEM_PROMPT,
              temperature: 0.35,
              abortSignal: AbortSignal.timeout(TIMEOUT_MS),
              httpOptions: { retryOptions: { attempts: 1 } },
            },
          });
          const text = response.text?.trim();
          if (text && text.length >= 10) {
            return { summary: text.slice(0, 500), source: "ai", notice: null };
          }
        } catch {
          // 다음 모델 시도
        }
      }
      throw new Error("Gemini 코칭 생성 실패");
    }

    const client = new Anthropic();
    const response = await client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 280,
      system: [{ type: "text", text: INSIGHTS_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: prompt }],
    });
    const textBlock = response.content.find((b) => b.type === "text");
    const text = textBlock && "text" in textBlock ? textBlock.text.trim() : "";
    if (text.length >= 10) {
      return { summary: text.slice(0, 500), source: "ai", notice: null };
    }
    throw new Error("Claude 코칭 응답이 비어 있어요");
  } catch (error) {
    logAiFailure("insights/summary", error);
    await options.onAiFailed?.();
    return {
      summary: req.fallbackNarrative,
      source: "rules",
      notice: "AI 연결이 원활하지 않아 기본 규칙 요약을 보여드려요",
    };
  }
}

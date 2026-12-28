// POST /api/parse-receipt — 촬영하거나 앨범에서 고른 영수증 사진에서 지출 내역을 추출한다.
// - 로그인한 계정만 호출할 수 있고, Spring DB 계정별 AI 크레딧(feature: "receipt")을 차감한다.
// - 사진은 메모리에서만 처리해 외부 AI 모델에 전달한 뒤 즉시 버리며, Planny 서버나 DB에 저장하지 않는다.
// - 인식 실패 또는 유효 내역 0건이면 차감한 크레딧을 즉시 환불한다.

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI } from "@google/genai";
import * as z from "zod/v4";
import { CATEGORIES } from "@planny/core/types";
import { matchEventForExpense, type ParsedExpenseItem } from "@planny/core/expense-paste";
import { callOpenAiStructured } from "@/lib/ai/openai";
import { createAccountAiGuard } from "@/lib/api/ai-credits";
import { logAiFailure } from "@/lib/api/log-ai-error";
import { readJsonBody } from "@/lib/api/read-json";
import { verifyAiRequestAuth } from "@/lib/api/verify-access-token";
import { getPredictStatus } from "@/lib/predict";
import { isISODate } from "@/lib/predict/schema";

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_BASE64_CHARS = 3_500_000;
const MAX_AMOUNT = 100_000_000;
const TIMEOUT_MS = 25_000;

const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const isoDate = z.string().refine(isISODate, "YYYY-MM-DD 형식의 날짜여야 해요");

const RequestSchema = z.object({
  imageBase64: z
    .string()
    .transform((raw) => raw.replace(/\s+/g, ""))
    .refine((s) => s.length >= 32 && s.length <= MAX_BASE64_CHARS && BASE64_PATTERN.test(s), "올바른 영수증 이미지 데이터가 아니에요"),
  mimeType: z.enum(ALLOWED_MIME_TYPES),
  defaultDate: isoDate,
  events: z
    .array(
      z.object({
        id: z.string().max(100),
        title: z.string().max(120),
        startDate: isoDate,
        endDate: isoDate,
        location: z.string().max(100).nullable(),
      }),
    )
    .max(200)
    .optional(),
});

const AiReceiptSchema = z.object({
  items: z.array(
    z.object({
      date: z.string().describe("결제 날짜 YYYY-MM-DD, 사진에서 보이지 않으면 기본 날짜"),
      merchant: z.string().describe("가맹점 또는 상호명"),
      amount: z.number().describe("최종 결제 합계 금액 (원, 양의 정수)"),
      category: z.enum(CATEGORIES),
    }),
  ),
});

const RECEIPT_SYSTEM_PROMPT = `너는 한국어·영어 영수증 사진에서 실제 결제된 지출 내역을 추출하는 파서야.
- 개별 품목이 여러 줄 있어도 영수증 1장이 하나의 결제라면 최종 합계(결제 금액·합계·Total) 1건으로 묶어.
- 취소·환불 영수증이거나 영수증이 아닌 사진이면 items를 빈 배열로 돌려줘.
- 부가세·거스름돈·할인 전 금액이 아니라 실제로 결제한 최종 금액(원, 양의 정수)만 넣어.
- 상호명이 잘 보이도록 간결하게 정리하고, 날짜가 안 보이면 메시지에 적힌 기본 날짜를 써.
- 카테고리는 meal, cafe, delivery, grocery, transport, lodging, shopping, culture, gift, subscription, etc 중 하나로 골라.`;

async function parseReceiptWithAi(
  imageBase64: string,
  mimeType: AllowedMimeType,
  defaultDate: string,
  allowAi: () => Promise<boolean>,
  onAiFailed: () => Promise<void>,
): Promise<z.infer<typeof AiReceiptSchema> | null> {
  const { activeProvider } = getPredictStatus();
  if (activeProvider === "rules") return null;
  if (!(await allowAi())) return null;

  const prompt = `기본 날짜: ${defaultDate}\n위 영수증 사진에서 최종 결제 내역을 추출해 줘.`;
  const imageDataUrl = `data:${mimeType};base64,${imageBase64}`;

  try {
    let result: z.infer<typeof AiReceiptSchema> | null = null;
    if (activeProvider === "openai") {
      const raw = await callOpenAiStructured({
        system: RECEIPT_SYSTEM_PROMPT,
        prompt,
        imageDataUrl,
        schemaName: "parsed_receipt",
        jsonSchema: z.toJSONSchema(AiReceiptSchema) as Record<string, unknown>,
        maxCompletionTokens: 1024,
        temperature: 0.1,
        timeoutMs: TIMEOUT_MS,
      });
      const parsed = AiReceiptSchema.safeParse(raw);
      result = parsed.success ? parsed.data : null;
    } else if (activeProvider === "gemini") {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const schema = z.toJSONSchema(AiReceiptSchema) as Record<string, unknown>;
      delete schema.$schema;
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              { inlineData: { mimeType, data: imageBase64 } },
            ],
          },
        ],
        config: {
          systemInstruction: RECEIPT_SYSTEM_PROMPT,
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
          httpOptions: { retryOptions: { attempts: 1 } },
        },
      });
      if (response.text) {
        const parsed = AiReceiptSchema.safeParse(JSON.parse(response.text));
        result = parsed.success ? parsed.data : null;
      }
    } else {
      const client = new Anthropic();
      const response = await client.beta.messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 1024,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: betaZodOutputFormat(AiReceiptSchema) },
        system: [{ type: "text", text: RECEIPT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: mimeType,
                  data: imageBase64,
                },
              },
              { type: "text", text: prompt },
            ],
          },
        ],
      });
      result = response.parsed_output ?? null;
    }

    if (!result || result.items.length === 0) {
      await onAiFailed();
      return null;
    }
    return result;
  } catch (error) {
    logAiFailure("parse-receipt", error);
    await onAiFailed();
    return null;
  }
}

export async function POST(request: Request) {
  const auth = await verifyAiRequestAuth(request);
  if (auth.status === "unauthenticated") {
    return Response.json(
      { error: "로그인한 계정에서만 영수증 사진 인식을 사용할 수 있어요" },
      { status: 401 },
    );
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return Response.json({ error: body.error }, { status: body.status });

  const parsed = RequestSchema.safeParse(body.data);
  if (!parsed.success) {
    return Response.json({ error: "영수증 이미지 요청 형식이 올바르지 않아요" }, { status: 400 });
  }

  const { activeProvider } = getPredictStatus();
  if (activeProvider === "rules") {
    return Response.json({
      items: [],
      source: "rules" as const,
      notice: "AI 영수증 인식 키가 아직 설정되지 않았어요. '직접 적기'로 기록해 주세요",
    });
  }

  const { imageBase64, mimeType, defaultDate, events = [] } = parsed.data;
  const guard = createAccountAiGuard({ request, auth, feature: "receipt" });
  const aiResult = await parseReceiptWithAi(imageBase64, mimeType, defaultDate, guard.allowAi, guard.onAiFailed);

  if (aiResult && aiResult.items.length > 0) {
    const items: ParsedExpenseItem[] = aiResult.items
      .filter((item) => item.merchant.trim() && Number.isFinite(item.amount) && item.amount > 0 && item.amount <= MAX_AMOUNT)
      .slice(0, 10)
      .map((item) => {
        const date = isISODate(item.date) ? item.date : defaultDate;
        const merchant = item.merchant.trim().slice(0, 60);
        const matchedEvent = matchEventForExpense(date, merchant, events);
        return {
          date,
          merchant,
          amount: Math.round(item.amount),
          category: item.category,
          ...(matchedEvent ? { eventId: matchedEvent.eventId, eventTitle: matchedEvent.eventTitle } : {}),
        };
      });

    if (items.length > 0) {
      const credits = guard.getSummary();
      return Response.json({
        items,
        source: "ai" as const,
        notice: null,
        ...(credits ? { credits } : {}),
      });
    }
    await guard.onAiFailed();
  }

  const denied = guard.getDeniedNotice();
  const credits = guard.getSummary();
  return Response.json({
    items: [],
    source: "rules" as const,
    notice: denied ?? "영수증에서 결제 금액과 상호명을 읽지 못했어요. 크레딧은 차감되지 않았어요",
    ...(credits ? { credits } : {}),
  });
}

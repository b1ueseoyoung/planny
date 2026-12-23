// POST /api/parse-expense — 카드 승인 문자·영수증 텍스트에서 지출 내역을 추출한다.
// 1) 규칙 파서(parseExpenseText)로 먼저 정확히 추출
// 2) 규칙으로 못 찾았고 AI 키가 설정되어 있으면 OpenAI/Gemini/Claude 구조화 출력으로 보조 추출
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { GoogleGenAI } from "@google/genai";
import * as z from "zod/v4";
import { CATEGORIES } from "@planny/core/types";
import { callOpenAiStructured } from "@/lib/ai/openai";
import { readJsonBody } from "@/lib/api/read-json";
import { matchEventForExpense, parseExpenseText, type ParsedExpenseItem } from "@planny/core/expense-paste";
import { getPredictStatus } from "@/lib/predict";
import { isISODate } from "@/lib/predict/schema";
import { createAccountAiGuard } from "@/lib/api/ai-credits";
import { verifyAiRequestAuth } from "@/lib/api/verify-access-token";
import { logAiFailure } from "@/lib/api/log-ai-error";

const MAX_BODY_BYTES = 32 * 1024;
const TIMEOUT_MS = 12_000;

const isoDate = z.string().refine(isISODate, "YYYY-MM-DD 형식의 날짜여야 해요");

const RequestSchema = z.object({
  text: z.string().trim().min(1, "붙여넣을 내용이 비어 있어요").max(4000),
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

const AiExtractedSchema = z.object({
  items: z.array(
    z.object({
      date: z.string().describe("YYYY-MM-DD, 없으면 기본 날짜"),
      merchant: z.string().describe("가맹점 또는 사용처 이름"),
      amount: z.number().describe("결제 금액 (원, 양의 정수)"),
      category: z.enum(CATEGORIES),
    }),
  ),
});

const PARSE_SYSTEM_PROMPT = `너는 한국 카드 승인 문자나 영수증 텍스트에서 실제 지출 내역만 추출하는 파서야.
- 취소·환불·입금 내역은 빼.
- 누적 금액이나 잔액이 아니라 실제 결제 금액만 넣어.
- 날짜가 없으면 메시지에 적힌 기본 날짜를 써.
- 카테고리는 meal, cafe, delivery, grocery, transport, lodging, shopping, culture, gift, subscription, etc 중 하나로 골라.`;

async function parseWithAi(
  text: string,
  defaultDate: string,
  allowAi: () => boolean | Promise<boolean>,
  onAiFailed?: () => void | Promise<void>,
): Promise<z.infer<typeof AiExtractedSchema> | null> {
  const { activeProvider } = getPredictStatus();
  if (activeProvider === "rules") return null;
  // 규칙 파서가 못 찾아서 실제로 AI를 부르기 직전에만 센다.
  if (!(await allowAi())) return null;

  const prompt = `기본 날짜: ${defaultDate}\n텍스트:\n${text}`;
  try {
    let result: z.infer<typeof AiExtractedSchema> | null = null;
    if (activeProvider === "openai") {
      const raw = await callOpenAiStructured({
        system: PARSE_SYSTEM_PROMPT,
        prompt,
        schemaName: "parsed_expenses",
        jsonSchema: z.toJSONSchema(AiExtractedSchema) as Record<string, unknown>,
        maxCompletionTokens: 1024,
        temperature: 0.1,
        timeoutMs: TIMEOUT_MS,
      });
      const parsed = AiExtractedSchema.safeParse(raw);
      result = parsed.success ? parsed.data : null;
    } else if (activeProvider === "gemini") {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const schema = z.toJSONSchema(AiExtractedSchema) as Record<string, unknown>;
      delete schema.$schema;
      const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
        contents: prompt,
        config: {
          systemInstruction: PARSE_SYSTEM_PROMPT,
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
          httpOptions: { retryOptions: { attempts: 1 } },
        },
      });
      if (response.text) {
        const parsed = AiExtractedSchema.safeParse(JSON.parse(response.text));
        result = parsed.success ? parsed.data : null;
      }
    } else {
      const client = new Anthropic();
      const response = await client.beta.messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 1024,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: betaZodOutputFormat(AiExtractedSchema) },
        system: [{ type: "text", text: PARSE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: prompt }],
      });
      result = response.parsed_output ?? null;
    }

    if (!result || result.items.length === 0) {
      await onAiFailed?.();
      return null;
    }
    return result;
  } catch (error) {
    logAiFailure("parse-expense", error);
    await onAiFailed?.();
    return null;
  }
}

export async function POST(request: Request) {
  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return Response.json({ error: body.error }, { status: body.status });

  const parsed = RequestSchema.safeParse(body.data);
  if (!parsed.success) {
    return Response.json({ error: "요청 형식이 올바르지 않아요" }, { status: 400 });
  }

  const { text, defaultDate, events = [] } = parsed.data;
  const ruleResult = parseExpenseText(text, defaultDate, events);
  if (ruleResult.items.length > 0) {
    return Response.json({
      items: ruleResult.items,
      skippedCancelled: ruleResult.skippedCancelled,
      source: "rules" as const,
    });
  }

  const auth = await verifyAiRequestAuth(request);
  if (auth.status === "unauthenticated") {
    return Response.json({
      items: [],
      skippedCancelled: ruleResult.skippedCancelled,
      source: "rules" as const,
    });
  }

  const guard = createAccountAiGuard({ request, auth, feature: "parse_expense" });
  const aiResult = await parseWithAi(text, defaultDate, guard.allowAi, guard.onAiFailed);
  const credits = guard.getSummary();
  if (aiResult && aiResult.items.length > 0) {
    const items: ParsedExpenseItem[] = aiResult.items
      .filter((item) => item.merchant.trim() && Number.isFinite(item.amount) && item.amount > 0)
      .slice(0, 30)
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
      return Response.json({
        items,
        skippedCancelled: ruleResult.skippedCancelled,
        source: "ai" as const,
        ...(credits ? { credits } : {}),
      });
    }
    await guard.onAiFailed();
  }

  return Response.json({
    items: [],
    skippedCancelled: ruleResult.skippedCancelled,
    source: "rules" as const,
    ...(guard.getSummary() ? { credits: guard.getSummary() } : {}),
  });
}

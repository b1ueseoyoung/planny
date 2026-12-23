// 서버 전용: OpenAI로 일정 문장을 이해한다. (유료 API 키 필요)
// API 키가 브라우저로 새지 않도록 이 파일은 predict/index.ts(→ api/predict/route.ts)에서만 import 하기.
import * as z from "zod/v4";
import type { PredictRequest } from "@planny/core/types";
import type { UnderstoodEvent } from "@planny/core/predict/types";
import { callOpenAiStructured } from "../ai/openai";
import { SYSTEM_PROMPT, UnderstoodEventSchema, buildUserMessage, sanitizeUnderstood } from "./schema";

const TIMEOUT_MS = 18_000;
const responseJsonSchema = z.toJSONSchema(UnderstoodEventSchema) as Record<string, unknown>;

export async function understandWithOpenAi(req: PredictRequest): Promise<UnderstoodEvent> {
  const raw = await callOpenAiStructured({
    system: SYSTEM_PROMPT,
    prompt: buildUserMessage(req),
    schemaName: "understood_event",
    jsonSchema: responseJsonSchema,
    maxCompletionTokens: 1500,
    temperature: 0.2,
    timeoutMs: TIMEOUT_MS,
  });

  const parsed = UnderstoodEventSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`OpenAI 응답 형식이 달라요: ${parsed.error.message}`);
  }
  return sanitizeUnderstood(parsed.data, req);
}

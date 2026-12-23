// 서버 전용: OpenAI Chat Completions REST API 호출 유틸리티.
// 추가 SDK 없이 Node 내장 fetch를 사용하고, API 키나 원문 응답을 로그·오류 메시지에 남기지 않는다.

export const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";
const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";

export function getOpenAiModel(): string {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
}

/** OpenAI 추론 계열(o1/o3/o4/gpt-5)은 임의 temperature 값을 거절하므로 생략한다. */
export function supportsCustomTemperature(model: string): boolean {
  return !/^(o\d|gpt-5)/i.test(model.trim());
}

/**
 * OpenAI Structured Outputs(`strict: true`) 규칙에 맞게 JSON Schema를 정규화한다.
 * - `$schema` 제거
 * - 모든 `type: "object"`에 `additionalProperties: false`와 전체 `properties` 키의 `required` 보장
 */
export function toStrictOpenAiSchema(input: unknown): Record<string, unknown> {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (!node || typeof node !== "object") return node;

    const record = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      if (key === "$schema") continue;
      if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
        const props: Record<string, unknown> = {};
        for (const [propKey, propVal] of Object.entries(value as Record<string, unknown>)) {
          props[propKey] = visit(propVal);
        }
        out.properties = props;
      } else {
        out[key] = visit(value);
      }
    }

    if (out.type === "object" && out.properties && typeof out.properties === "object") {
      out.additionalProperties = false;
      out.required = Object.keys(out.properties as Record<string, unknown>);
    }
    return out;
  };

  return visit(input) as Record<string, unknown>;
}

interface OpenAiHttpError extends Error {
  status?: number;
}

interface ChatCompletionPayload {
  choices?: Array<{
    message?: {
      content?: string | null;
      refusal?: string | null;
    };
  }>;
}

interface BaseCallOptions {
  system: string;
  prompt: string;
  maxCompletionTokens: number;
  temperature?: number;
  timeoutMs?: number;
  model?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

async function requestChatCompletion(
  body: Record<string, unknown>,
  options: Pick<BaseCallOptions, "timeoutMs" | "apiKey" | "fetchImpl">,
): Promise<string> {
  const apiKey = (options.apiKey ?? process.env.OPENAI_API_KEY)?.trim();
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY가 설정되지 않았어요");
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const response = await fetchFn(OPENAI_CHAT_COMPLETIONS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
  });

  if (!response.ok) {
    const err: OpenAiHttpError = new Error(`OpenAI API 요청 실패 (HTTP ${response.status})`);
    err.status = response.status;
    throw err;
  }

  const payload = (await response.json()) as ChatCompletionPayload;
  const message = payload.choices?.[0]?.message;
  if (message?.refusal) {
    throw new Error("AI가 이 요청에 대한 답변을 거절했어요");
  }
  const content = message?.content?.trim();
  if (!content) {
    throw new Error("OpenAI 응답이 비어 있어요");
  }
  return content;
}

export async function callOpenAiText(options: BaseCallOptions): Promise<string> {
  const model = options.model?.trim() || getOpenAiModel();
  const body: Record<string, unknown> = {
    model,
    max_completion_tokens: options.maxCompletionTokens,
    messages: [
      { role: "system", content: options.system },
      { role: "user", content: options.prompt },
    ],
  };
  if (typeof options.temperature === "number" && supportsCustomTemperature(model)) {
    body.temperature = options.temperature;
  }
  return requestChatCompletion(body, options);
}

export interface StructuredCallOptions extends BaseCallOptions {
  schemaName: string;
  jsonSchema: Record<string, unknown>;
}

export async function callOpenAiStructured(options: StructuredCallOptions): Promise<unknown> {
  const model = options.model?.trim() || getOpenAiModel();
  const body: Record<string, unknown> = {
    model,
    max_completion_tokens: options.maxCompletionTokens,
    response_format: {
      type: "json_schema",
      json_schema: {
        name: options.schemaName,
        strict: true,
        schema: toStrictOpenAiSchema(options.jsonSchema),
      },
    },
    messages: [
      { role: "system", content: options.system },
      { role: "user", content: options.prompt },
    ],
  };
  if (typeof options.temperature === "number" && supportsCustomTemperature(model)) {
    body.temperature = options.temperature;
  }
  const raw = await requestChatCompletion(body, options);
  return JSON.parse(raw) as unknown;
}

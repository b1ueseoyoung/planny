// 서버 전용: OpenAI Chat Completions REST API 호출 유틸리티.
// 추가 SDK 없이 Node 내장 fetch를 사용하고, API 키나 원문 응답을 로그·오류 메시지에 남기지 않는다.

export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";
const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";

export function getOpenAiModel(): string {
  return process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
}

/** OpenAI 추론 계열(o1/o3/o4/gpt-5/gpt-6)인지 판별한다. */
export function isReasoningModel(model: string): boolean {
  return /^(o\d|gpt-5|gpt-6)/i.test(model.trim());
}

/** OpenAI 추론 계열은 임의 temperature 값을 거절할 수 있으므로 생략한다. */
export function supportsCustomTemperature(model: string): boolean {
  return !isReasoningModel(model);
}

/**
 * Chat Completions에서 `reasoning_effort: "none"`을 지원하는 모델(Luna·Sol 등)은
 * 기본값(medium) 대신 "none"으로 호출해 응답 속도와 토큰 비용을 줄인다.
 */
export function defaultReasoningEffort(model: string): string | undefined {
  const configured = process.env.OPENAI_REASONING_EFFORT?.trim().toLowerCase();
  if (configured) return configured;
  if (/^(gpt-6-luna|gpt-6-sol|gpt-6\.1-terra|gpt-5\.6-)/i.test(model.trim())) {
    return "none";
  }
  return undefined;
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
  /** data:image/jpeg;base64,... 형식의 멀티모달(Vision) 이미지 URL */
  imageDataUrl?: string;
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

function buildBaseBody(options: BaseCallOptions): Record<string, unknown> {
  const model = options.model?.trim() || getOpenAiModel();
  const instructionRole = isReasoningModel(model) ? "developer" : "system";
  const userContent = options.imageDataUrl
    ? [
        { type: "text", text: options.prompt },
        { type: "image_url", image_url: { url: options.imageDataUrl, detail: "auto" } },
      ]
    : options.prompt;
  const body: Record<string, unknown> = {
    model,
    max_completion_tokens: options.maxCompletionTokens,
    messages: [
      { role: instructionRole, content: options.system },
      { role: "user", content: userContent },
    ],
  };
  const effort = defaultReasoningEffort(model);
  if (effort) {
    body.reasoning_effort = effort;
  }
  if (typeof options.temperature === "number" && supportsCustomTemperature(model)) {
    body.temperature = options.temperature;
  }
  return body;
}

export async function callOpenAiText(options: BaseCallOptions): Promise<string> {
  return requestChatCompletion(buildBaseBody(options), options);
}

export interface StructuredCallOptions extends BaseCallOptions {
  schemaName: string;
  jsonSchema: Record<string, unknown>;
}

export async function callOpenAiStructured(options: StructuredCallOptions): Promise<unknown> {
  const body = buildBaseBody(options);
  body.response_format = {
    type: "json_schema",
    json_schema: {
      name: options.schemaName,
      strict: true,
      schema: toStrictOpenAiSchema(options.jsonSchema),
    },
  };
  const raw = await requestChatCompletion(body, options);
  return JSON.parse(raw) as unknown;
}

// 서버 전용: 계산된 사실(facts)을 바탕으로 OpenAI, Gemini 또는 Claude가 자연스러운 한국어 답변을 다듬는다.
// 숫자와 계산은 절대 AI에게 맡기지 않고, engine.ts가 계산한 facts만 전달한다.
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import type { ChatTurn, ComputedAnswer } from "@planny/core/assistant/types";
import { callOpenAiText } from "../ai/openai";

const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"];
const CLAUDE_MODEL = "claude-opus-5-5";
const TIMEOUT_MS = 12_000;

const CHAT_SYSTEM_PROMPT = `너는 한국 개인 소비·일정 관리 앱 'Planny'의 AI 어시스턴트야.
아래 규칙을 반드시 지켜:
1. 반드시 친근한 한국어 해요체로 2~4문장 이내로 간결하게 답해.
2. 새로운 금액·비율·날짜를 절대 직접 계산하거나 추측하지 마. 반드시 '계산된 사실(facts)'에 적힌 숫자만 정확히 사용해.
3. 마크다운 제목(#)이나 복잡한 표는 쓰지 말고, 바로 읽기 좋은 자연스러운 문장으로 말해.
4. 사용자가 바로 실행할 수 있는 짧은 조언이 facts에 있으면 자연스럽게 덧붙여.`;

function buildPrompt(question: string, computed: ComputedAnswer, history: ChatTurn[] = []): string {
  const recent = history
    .slice(-4)
    .map((t) => `${t.role === "user" ? "사용자" : "플래니"}: ${t.text}`)
    .join("\n");

  return [
    recent ? `최근 대화:\n${recent}` : null,
    `사용자 질문: ${question}`,
    `질문 유형: ${computed.intent}`,
    `계산된 사실(facts): ${JSON.stringify(computed.facts)}`,
    `기본 요약: ${computed.reply}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function cleanReply(text: string | undefined | null): string | null {
  const trimmed = text?.trim();
  if (!trimmed || trimmed.length < 5) return null;
  return trimmed.slice(0, 800);
}

export async function polishWithOpenAi(
  question: string,
  computed: ComputedAnswer,
  history?: ChatTurn[],
): Promise<string> {
  const text = await callOpenAiText({
    system: CHAT_SYSTEM_PROMPT,
    prompt: buildPrompt(question, computed, history),
    maxCompletionTokens: 400,
    temperature: 0.3,
    timeoutMs: TIMEOUT_MS,
  });
  const reply = cleanReply(text);
  if (!reply) throw new Error("OpenAI 응답이 비어 있어요");
  return reply;
}

export async function polishWithGemini(
  question: string,
  computed: ComputedAnswer,
  history?: ChatTurn[],
): Promise<string> {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const chosen = process.env.GEMINI_MODEL?.trim();
  const models = chosen ? [chosen, ...GEMINI_MODELS.filter((m) => m !== chosen)] : GEMINI_MODELS;
  const prompt = buildPrompt(question, computed, history);
  let lastError: unknown = new Error("Gemini 응답 실패");

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction: CHAT_SYSTEM_PROMPT,
          temperature: 0.3,
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
          httpOptions: { retryOptions: { attempts: 1 } },
        },
      });
      const reply = cleanReply(response.text);
      if (reply) return reply;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export async function polishWithClaude(
  question: string,
  computed: ComputedAnswer,
  history?: ChatTurn[],
): Promise<string> {
  const client = new Anthropic();
  const response = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 400,
    system: [{ type: "text", text: CHAT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: buildPrompt(question, computed, history) }],
  });

  const textBlock = response.content.find((b) => b.type === "text");
  const reply = cleanReply(textBlock && "text" in textBlock ? textBlock.text : null);
  if (!reply) throw new Error("Claude 응답이 비어 있어요");
  return reply;
}

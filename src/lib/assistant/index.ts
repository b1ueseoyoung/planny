// 서버 전용: AI 소비·일정 어시스턴트 진입점
// 1) engine.ts가 코드로 모든 숫자·일정·사람·예산을 정확히 계산한다.
// 2) AI 키(GEMINI_API_KEY 또는 ANTHROPIC_API_KEY)가 있으면 계산된 facts만 넘겨 문장을 자연스럽게 다듬고,
//    키가 없거나 실패하면 계산된 규칙 답변을 그대로 돌려준다.
import { getPredictStatus } from "../predict";
import { answerQuestion } from "./engine";
import { polishWithClaude, polishWithGemini } from "./llm";
import type { ChatRequest, ChatResponse } from "./types";

export async function respondToChat(req: ChatRequest): Promise<ChatResponse> {
  const computed = answerQuestion(req.question, {
    data: req.data,
    today: req.today,
    fixedExpenses: req.fixedExpenses,
    monthlyBudgets: req.monthlyBudgets,
    savedGoals: req.savedGoals,
    excludedCategories: req.excludedCategories,
  });

  const { activeProvider } = getPredictStatus();
  if (activeProvider === "rules") {
    return {
      reply: computed.reply,
      intent: computed.intent,
      source: "rules",
      notice: "AI 키가 없어 규칙 분석으로 답했어요. 계산 결과는 동일하게 정확해요",
      links: computed.links,
      followUps: computed.followUps,
    };
  }

  try {
    const polished =
      activeProvider === "gemini"
        ? await polishWithGemini(req.question, computed, req.history)
        : await polishWithClaude(req.question, computed, req.history);
    return {
      reply: polished,
      intent: computed.intent,
      source: "ai",
      notice: null,
      links: computed.links,
      followUps: computed.followUps,
    };
  } catch (error) {
    console.error(`[chat] ${activeProvider} 실패, 규칙 답변으로 대신해요:`, error);
    return {
      reply: computed.reply,
      intent: computed.intent,
      source: "rules",
      notice: "AI 연결이 원활하지 않아 규칙 분석으로 대신 답했어요",
      links: computed.links,
      followUps: computed.followUps,
    };
  }
}

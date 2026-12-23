// 서버 전용: AI 소비·일정 어시스턴트 진입점
// 1) 일정 추가 요청이면 predictEvent로 예상 지출과 월말 예산 영향을 계산해 원클릭 저장 카드를 돌려준다.
// 2) 일반 질문이면 engine.ts가 코드로 모든 숫자·일정·사람·예산을 정확히 계산한다.
// 3) AI 키(GEMINI_API_KEY 또는 ANTHROPIC_API_KEY)가 있으면 계산된 facts만 넘겨 문장을 자연스럽게 다듬고,
//    키가 없거나 실패하면 계산된 규칙 답변을 그대로 돌려준다.
import { buildHistorySummary } from "@planny/core/history";
import { getPredictStatus, predictEvent, type AiOptions } from "../predict";
import { logAiFailure } from "../api/log-ai-error";
import { answerQuestion, buildCreateEventAnswer, extractCreateEventText } from "@planny/core/assistant/engine";
import { polishWithClaude, polishWithGemini, polishWithOpenAi } from "./llm";
import type { ChatRequest, ChatResponse } from "@planny/core/assistant/types";

export async function respondToChat(req: ChatRequest, options: AiOptions = {}): Promise<ChatResponse> {
  const ctx = {
    data: req.data,
    today: req.today,
    fixedExpenses: req.fixedExpenses,
    monthlyBudgets: req.monthlyBudgets,
    savedGoals: req.savedGoals,
    excludedCategories: req.excludedCategories,
    dailyBaseline: req.dailyBaseline,
  };

  // 액션형 일정 등록 요청 ("다음 주 토요일 민지랑 성수동 저녁 추가해 줘")
  const eventText = extractCreateEventText(req.question);
  if (eventText) {
    const predicted = await predictEvent({
      text: eventText,
      defaultDate: req.today,
      today: req.today,
      history: buildHistorySummary(req.data, req.today, req.dailyBaseline),
    }, options);
    const built = buildCreateEventAnswer(predicted.prediction, predicted.source, ctx);
    return {
      reply: built.reply,
      intent: built.intent,
      source: predicted.source === "ai" ? "ai" : "rules",
      notice: predicted.notice,
      links: built.links,
      followUps: built.followUps,
      suggestedEvent: built.suggestedEvent,
    };
  }

  const computed = answerQuestion(req.question, ctx);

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

  if (options.allowAi && !(await options.allowAi())) {
    return {
      reply: computed.reply,
      intent: computed.intent,
      source: "rules",
      notice:
        options.getDeniedNotice?.() ??
        options.deniedNotice ??
        "AI 사용 한도를 넘어 규칙 분석으로 답했어요. 계산 결과는 동일하게 정확해요",
      links: computed.links,
      followUps: computed.followUps,
    };
  }

  try {
    const polished =
      activeProvider === "openai"
        ? await polishWithOpenAi(req.question, computed, req.history)
        : activeProvider === "gemini"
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
    logAiFailure("chat", error);
    await options.onAiFailed?.();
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

// POST /api/chat — 소비·일정 질문에 코드 계산 + 선택적 AI 문장 다듬기로 답한다.
import { readJsonBody } from "@/lib/api/read-json";
import { respondToChat } from "@/lib/assistant";
import { createAccountAiGuard } from "@/lib/api/ai-credits";
import { verifyAiRequestAuth } from "@/lib/api/verify-access-token";
import { MAX_CHAT_BODY_BYTES, parseChatRequest } from "@/lib/assistant/request";

export async function POST(request: Request) {
  const body = await readJsonBody(request, MAX_CHAT_BODY_BYTES);
  if (!body.ok) {
    return Response.json({ error: body.error }, { status: body.status });
  }

  const parsed = parseChatRequest(body.data);
  if (!parsed.ok) {
    return Response.json({ error: "요청 형식이 올바르지 않아요", details: parsed.errors }, { status: 400 });
  }

  const auth = await verifyAiRequestAuth(request);
  if (auth.status === "unauthenticated") {
    return Response.json(
      await respondToChat(parsed.data, {
        allowAi: () => false,
        deniedNotice: "로그인하면 AI 답변을 받을 수 있어요. 지금은 규칙 분석으로 답했어요",
      }),
    );
  }

  const guard = createAccountAiGuard({ request, auth, feature: "chat" });
  const result = await respondToChat(parsed.data, {
    allowAi: guard.allowAi,
    getDeniedNotice: guard.getDeniedNotice,
    onAiFailed: guard.onAiFailed,
  });
  const credits = guard.getSummary();
  return Response.json(credits ? { ...result, credits } : result);
}

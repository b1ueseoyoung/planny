// POST /api/chat — 소비·일정 질문에 코드 계산 + 선택적 AI 문장 다듬기로 답한다.
import { readJsonBody } from "@/lib/api/read-json";
import { respondToChat } from "@/lib/assistant";
import { aiAllowanceFor } from "@/lib/api/rate-limit";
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

  return Response.json(await respondToChat(parsed.data, { allowAi: aiAllowanceFor(request) }));
}

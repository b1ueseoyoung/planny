// POST /api/insights/summary — 집계된 소비 지표만 받아 AI 한 줄 코칭을 생성한다.
import { readJsonBody } from "@/lib/api/read-json";
import { createAccountAiGuard } from "@/lib/api/ai-credits";
import { verifyAiRequestAuth } from "@/lib/api/verify-access-token";
import {
  generateAiInsightsSummary,
  MAX_INSIGHTS_BODY_BYTES,
  parseInsightsAiRequest,
} from "@/lib/insights-ai";

export async function POST(request: Request) {
  const body = await readJsonBody(request, MAX_INSIGHTS_BODY_BYTES);
  if (!body.ok) {
    return Response.json({ error: body.error }, { status: body.status });
  }

  const parsed = parseInsightsAiRequest(body.data);
  if (!parsed.ok) {
    return Response.json({ error: "요청 형식이 올바르지 않아요", details: parsed.errors }, { status: 400 });
  }

  const auth = await verifyAiRequestAuth(request);
  if (auth.status === "unauthenticated") {
    return Response.json(
      await generateAiInsightsSummary(parsed.data, {
        allowAi: () => false,
        deniedNotice: "로그인하면 AI 코칭 요약을 받을 수 있어요. 지금은 규칙 요약을 보여드려요",
      }),
    );
  }

  const guard = createAccountAiGuard({ request, auth, feature: "insights" });
  const result = await generateAiInsightsSummary(parsed.data, {
    allowAi: guard.allowAi,
    getDeniedNotice: guard.getDeniedNotice,
    onAiFailed: guard.onAiFailed,
  });
  const credits = guard.getSummary();
  return Response.json(credits ? { ...result, credits } : result);
}

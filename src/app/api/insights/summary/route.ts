// POST /api/insights/summary — 집계된 소비 지표만 받아 AI 한 줄 코칭을 생성한다.
import { readJsonBody } from "@/lib/api/read-json";
import { aiAllowanceFor } from "@/lib/api/rate-limit";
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

  return Response.json(await generateAiInsightsSummary(parsed.data, { allowAi: aiAllowanceFor(request) }));
}

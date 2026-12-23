// GET /api/ai/credits — 로그인한 사용자의 이번 달 AI 크레딧 잔여량과 오늘 일정 예상 한도를 조회한다.
import { bffFetch } from "@/lib/server-bff";

export async function GET() {
  return bffFetch("/api/v1/me/ai-usage");
}

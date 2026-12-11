// GET /api/status — AI 예측 키 설정 여부와 백엔드 서버 연결 설정 상태를 반환 (비밀 키 값은 절대 노출하지 않음)
import { connection } from "next/server";
import { getPredictStatus } from "@/lib/predict";

export async function GET() {
  await connection();
  const ai = getPredictStatus();
  const serverConfigured = Boolean(process.env.PLANNY_SERVER_URL?.trim());
  return Response.json({
    ...ai,
    serverConfigured,
  });
}

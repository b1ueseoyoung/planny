// BFF 쓰기 라우트 공통: 크기 한도를 지키며 본문을 문자열로 읽는다. 넘으면 413 응답을 돌려준다.
import { readBodyBytes } from "@/lib/api/read-json";

export const DEFAULT_BFF_BODY_BYTES = 256 * 1024;
export const APP_DATA_BODY_BYTES = 8 * 1024 * 1024;

export type BffBodyResult = { ok: true; text: string } | { ok: false; response: Response };

export async function readBffBody(request: Request, maxBytes: number = DEFAULT_BFF_BODY_BYTES): Promise<BffBodyResult> {
  const read = await readBodyBytes(request, maxBytes);
  if (read.ok) return { ok: true, text: new TextDecoder().decode(read.bytes) };
  const tooLarge = read.status === 413;
  return {
    ok: false,
    response: Response.json(
      {
        code: tooLarge ? "PAYLOAD_TOO_LARGE" : "BAD_REQUEST",
        detail: tooLarge ? "요청 본문이 너무 커요." : "요청 본문을 읽지 못했어요.",
      },
      { status: read.status, headers: { "Cache-Control": "no-store" } },
    ),
  };
}

import { forwardedClientIpHeaders } from "@/lib/api/rate-limit";
import { readBffBody } from "@/lib/bff/body";
import { isTokenPair } from "@/lib/bff/token-refresh";
import { bffFetch, bffJson, setAuthCookies } from "@/lib/server-bff";

const MAX_BODY_BYTES = 16 * 1024;

/** 비밀번호를 바꾼다. 예전 토큰은 모두 폐기되므로 서버가 준 새 토큰으로 쿠키를 바꿔 이 브라우저의 로그인을 이어 간다. */
export async function PUT(request: Request) {
  const read = await readBffBody(request, MAX_BODY_BYTES);
  if (!read.ok) return read.response;

  const upstream = await bffFetch("/api/v1/me/password", {
    method: "PUT",
    headers: forwardedClientIpHeaders(request),
    body: read.text,
  });
  if (!upstream.ok) return upstream;

  const tokens: unknown = await upstream.json().catch(() => null);
  if (!isTokenPair(tokens)) {
    return bffJson({ code: "SERVER_ERROR", detail: "비밀번호는 바뀌었어요. 새 비밀번호로 다시 로그인해 주세요." }, 502);
  }
  await setAuthCookies(tokens);
  // 토큰은 httpOnly 쿠키에만 넣고 본문으로는 보내지 않는다
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

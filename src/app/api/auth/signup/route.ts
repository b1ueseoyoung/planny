import { readJsonBody } from "@/lib/api/read-json";
import { forwardedClientIpHeaders, limitSignup } from "@/lib/api/rate-limit";
import { getServerBaseUrl, parseUpstreamError, setAuthCookies, type ServerUser, type TokenPair } from "@/lib/server-bff";

const MAX_BODY_BYTES = 16 * 1024;

export async function POST(request: Request) {
  const baseUrl = getServerBaseUrl();
  if (!baseUrl) {
    return Response.json(
      { code: "SERVER_NOT_CONFIGURED", detail: "서버 주소(PLANNY_SERVER_URL)가 설정되지 않았어요." },
      { status: 503 },
    );
  }

  // 웹 BFF에서 먼저 주소별 제한을 적용하고, Spring 서버에도 실제 클라이언트 주소를 전달해 BFF 주소 하나로 묶이지 않게 한다.
  const limited = limitSignup(request);
  if (limited) return limited;

  const read = await readJsonBody(request, MAX_BODY_BYTES);
  if (!read.ok) {
    return read.status === 413
      ? Response.json({ code: "PAYLOAD_TOO_LARGE", detail: "요청 본문이 너무 커요." }, { status: 413 })
      : Response.json({ code: "MALFORMED_REQUEST", detail: "요청 형식이 올바르지 않아요." }, { status: 400 });
  }
  if (typeof read.data !== "object" || read.data === null || Array.isArray(read.data)) {
    return Response.json({ code: "MALFORMED_REQUEST", detail: "요청 형식이 올바르지 않아요." }, { status: 400 });
  }
  // 필요한 필드만 넘긴다. 값의 타입 검사는 서버가 해서 서버의 검증 메시지가 그대로 나온다.
  const input = read.data as Record<string, unknown>;
  const body = { email: input.email, password: input.password, userName: input.userName };

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...forwardedClientIpHeaders(request) },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return Response.json({ code: "SERVER_UNREACHABLE", detail: "API 서버에 연결할 수 없어요." }, { status: 502 });
  }

  if (!upstream.ok) {
    const err = await parseUpstreamError(upstream);
    // parseUpstreamError는 Retry-After를 버리므로 여기서 그대로 전달한다.
    const retryAfter = upstream.headers.get("retry-after");
    return Response.json(err, {
      status: err.status,
      ...(retryAfter ? { headers: { "Retry-After": retryAfter } } : {}),
    });
  }

  const tokens = (await upstream.json()) as TokenPair;
  await setAuthCookies(tokens);

  const meRes = await fetch(`${baseUrl}/api/v1/me`, {
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
    cache: "no-store",
  }).catch(() => null);
  const user: ServerUser | null = meRes && meRes.ok ? ((await meRes.json()) as ServerUser) : null;

  return Response.json({ authenticated: true, user }, { status: 201 });
}

import { getServerBaseUrl, parseUpstreamError, setAuthCookies, type ServerUser, type TokenPair } from "@/lib/server-bff";

export async function POST(request: Request) {
  const baseUrl = getServerBaseUrl();
  if (!baseUrl) {
    return Response.json(
      { code: "SERVER_NOT_CONFIGURED", detail: "서버 주소(PLANNY_SERVER_URL)가 설정되지 않았어요." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ code: "MALFORMED_REQUEST", detail: "요청 형식이 올바르지 않아요." }, { status: 400 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/api/v1/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return Response.json({ code: "SERVER_UNREACHABLE", detail: "API 서버에 연결할 수 없어요." }, { status: 502 });
  }

  if (!upstream.ok) {
    const err = await parseUpstreamError(upstream);
    return Response.json(err, { status: err.status });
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

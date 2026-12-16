import { connection } from "next/server";
import { bffFetch, bffJson, getServerBaseUrl, readAuthCookies, type ServerUser } from "@/lib/server-bff";

export async function GET() {
  await connection();
  const serverConfigured = Boolean(getServerBaseUrl());
  if (!serverConfigured) {
    return bffJson({ serverConfigured: false, authenticated: false, user: null }, 200);
  }

  const { accessToken, refreshToken } = await readAuthCookies();
  if (!accessToken && !refreshToken) {
    return bffJson({ serverConfigured: true, authenticated: false, user: null }, 200);
  }

  const res = await bffFetch("/api/v1/me");
  if (res.status === 401) {
    // 서버가 세션을 거절한 경우만 "로그아웃됨"이다.
    return bffJson({ serverConfigured: true, authenticated: false, user: null }, 200);
  }
  if (!res.ok) {
    // 일시 오류는 로그아웃으로 답하지 않는다. 쿠키는 그대로 두고 502/503으로 알려서 화면이 상태를 바꾸지 않게 한다.
    const status = res.status === 503 ? 503 : 502;
    return bffJson(
      {
        serverConfigured: true,
        authenticated: false,
        user: null,
        code: "SESSION_CHECK_UNAVAILABLE",
        detail: "세션을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      },
      status,
    );
  }

  const user = (await res.json()) as ServerUser;
  return bffJson({ serverConfigured: true, authenticated: true, user }, 200);
}

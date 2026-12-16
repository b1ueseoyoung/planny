import { tokenRefresher } from "@/lib/bff/token-refresh";
import { clearAuthCookies, getServerBaseUrl, readAuthCookies } from "@/lib/server-bff";

export async function POST() {
  const baseUrl = getServerBaseUrl();
  const { refreshToken } = await readAuthCookies();

  if (refreshToken) {
    // 캐시된 갱신 결과로 세션이 되살아나지 않게 먼저 비운다.
    tokenRefresher.invalidate(refreshToken);
  }

  if (baseUrl && refreshToken) {
    await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    }).catch(() => undefined);
  }

  await clearAuthCookies();
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

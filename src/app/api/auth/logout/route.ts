import { clearAuthCookies, getServerBaseUrl, readAuthCookies } from "@/lib/server-bff";

export async function POST() {
  const baseUrl = getServerBaseUrl();
  const { refreshToken } = await readAuthCookies();

  if (baseUrl && refreshToken) {
    await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
    }).catch(() => undefined);
  }

  await clearAuthCookies();
  return new Response(null, { status: 204 });
}

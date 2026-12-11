import { connection } from "next/server";
import { bffFetch, getServerBaseUrl, readAuthCookies, type ServerUser } from "@/lib/server-bff";

export async function GET() {
  await connection();
  const serverConfigured = Boolean(getServerBaseUrl());
  if (!serverConfigured) {
    return Response.json({ serverConfigured: false, authenticated: false, user: null });
  }

  const { accessToken, refreshToken } = await readAuthCookies();
  if (!accessToken && !refreshToken) {
    return Response.json({ serverConfigured: true, authenticated: false, user: null });
  }

  const res = await bffFetch("/api/v1/me");
  if (!res.ok) {
    return Response.json({ serverConfigured: true, authenticated: false, user: null });
  }

  const user = (await res.json()) as ServerUser;
  return Response.json({ serverConfigured: true, authenticated: true, user });
}

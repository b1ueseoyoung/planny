import { readBffBody } from "@/lib/bff/body";
import { bffFetch, clearAuthCookies } from "@/lib/server-bff";

export async function GET() {
  return bffFetch("/api/v1/me");
}

export async function PATCH(request: Request) {
  const read = await readBffBody(request);
  if (!read.ok) return read.response;
  const body = read.text;
  return bffFetch("/api/v1/me", {
    method: "PATCH",
    body,
  });
}

export async function DELETE() {
  const res = await bffFetch("/api/v1/me", {
    method: "DELETE",
  });
  if (res.ok || res.status === 204) {
    await clearAuthCookies();
  }
  return res;
}

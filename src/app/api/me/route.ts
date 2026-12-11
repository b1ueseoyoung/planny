import { bffFetch } from "@/lib/server-bff";

export async function GET() {
  return bffFetch("/api/v1/me");
}

export async function PATCH(request: Request) {
  const body = await request.text();
  return bffFetch("/api/v1/me", {
    method: "PATCH",
    body,
  });
}

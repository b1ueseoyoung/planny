import { bffFetch } from "@/lib/server-bff";

export async function GET() {
  return bffFetch("/api/v1/me/preferences");
}

export async function PUT(request: Request) {
  const body = await request.text();
  return bffFetch("/api/v1/me/preferences", {
    method: "PUT",
    body,
  });
}

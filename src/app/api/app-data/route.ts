import { bffFetch } from "@/lib/server-bff";

export async function GET() {
  return bffFetch("/api/v1/app-data");
}

export async function PUT(request: Request) {
  const body = await request.text();
  return bffFetch("/api/v1/app-data", {
    method: "PUT",
    body,
  });
}

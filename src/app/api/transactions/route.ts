import { bffFetch } from "@/lib/server-bff";

export async function POST(request: Request) {
  const body = await request.text();
  return bffFetch("/api/v1/transactions", {
    method: "POST",
    body,
  });
}

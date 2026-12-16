import { readBffBody } from "@/lib/bff/body";
import { bffFetch } from "@/lib/server-bff";

export async function POST(request: Request) {
  const read = await readBffBody(request);
  if (!read.ok) return read.response;
  const body = read.text;
  return bffFetch("/api/v1/transactions", {
    method: "POST",
    body,
  });
}

import { readBffBody } from "@/lib/bff/body";
import { bffFetch } from "@/lib/server-bff";

export async function GET() {
  return bffFetch("/api/v1/me/preferences");
}

export async function PUT(request: Request) {
  const read = await readBffBody(request);
  if (!read.ok) return read.response;
  const body = read.text;
  return bffFetch("/api/v1/me/preferences", {
    method: "PUT",
    body,
  });
}

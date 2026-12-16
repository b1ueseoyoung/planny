import { APP_DATA_BODY_BYTES, readBffBody } from "@/lib/bff/body";
import { bffFetch } from "@/lib/server-bff";

export async function GET() {
  return bffFetch("/api/v1/app-data");
}

export async function PUT(request: Request) {
  const read = await readBffBody(request, APP_DATA_BODY_BYTES);
  if (!read.ok) return read.response;
  const body = read.text;
  return bffFetch("/api/v1/app-data", {
    method: "PUT",
    body,
  });
}

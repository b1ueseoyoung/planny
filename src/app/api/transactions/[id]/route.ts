import { readBffBody } from "@/lib/bff/body";
import { bffFetch } from "@/lib/server-bff";

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const read = await readBffBody(request);
  if (!read.ok) return read.response;
  const body = read.text;
  return bffFetch(`/api/v1/transactions/${encodeURIComponent(id)}`, {
    method: "PUT",
    body,
  });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return bffFetch(`/api/v1/transactions/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

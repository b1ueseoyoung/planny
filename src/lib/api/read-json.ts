// API 라우트 공통: 크기 제한을 지키며 JSON 요청 본문을 안전하게 읽는다.
// Content-Length가 없거나 거짓이어도 스트림을 읽는 도중 한도를 넘기면 즉시 중단한다.

export type ReadJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string };

export type ReadBytesResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; status: 400 | 413; error: string };

/** 크기 한도를 지키며 요청 본문을 바이트로 읽는다. 본문이 없으면 빈 배열이다. */
export async function readBodyBytes(request: Request, maxBytes: number): Promise<ReadBytesResult> {
  const declared = Number(request.headers.get("content-length"));
  if (declared > maxBytes) {
    return { ok: false, status: 413, error: "요청 본문이 너무 커요" };
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, status: 413, error: "요청 본문이 너무 커요" };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, status: 400, error: "요청 본문을 읽지 못했어요" };
    } finally {
      reader.releaseLock();
    }
  }

  const buffer = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: buffer };
}

export async function readJsonBody(request: Request, maxBytes: number): Promise<ReadJsonResult> {
  const read = await readBodyBytes(request, maxBytes);
  if (!read.ok) return read;

  try {
    return { ok: true, data: JSON.parse(new TextDecoder().decode(read.bytes)) };
  } catch {
    return { ok: false, status: 400, error: "JSON 본문이 필요해요" };
  }
}

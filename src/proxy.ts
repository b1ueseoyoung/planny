// /api/* 쓰기 요청이 같은 출처에서 왔는지 확인한다. 판단 규칙은 src/lib/api/same-origin.ts에 있다.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { CROSS_SITE_BODY, isAllowedWriteRequest } from "@/lib/api/same-origin";

export function proxy(request: NextRequest) {
  const allowed = isAllowedWriteRequest({
    method: request.method,
    secFetchSite: request.headers.get("sec-fetch-site"),
    origin: request.headers.get("origin"),
    host: request.headers.get("host"),
    forwardedHost: request.headers.get("x-forwarded-host"),
  });
  if (!allowed) {
    return NextResponse.json(CROSS_SITE_BODY, { status: 403 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/api/:path*",
};

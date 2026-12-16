// 모든 경로에 붙이는 보안 응답 헤더. next.config.ts의 headers()가 쓴다.

/**
 * Content-Security-Policy 값을 만든다.
 * 이 앱은 cacheComponents(PPR)로 정적 껍데기를 미리 만들어서 요청마다 바뀌는 nonce를 쓸 수 없다.
 * 그래서 script-src와 style-src에 'unsafe-inline'이 필요하고, 인라인 스크립트 주입은 CSP만으로 막지 못한다.
 * (테마 초기화 인라인 스크립트와 Next.js의 인라인 payload 때문이기도 하다.)
 * 나머지 지시어로 외부 로드, 프레임 삽입, 폼 전송, 플러그인을 막는다.
 */
export function buildContentSecurityPolicy(isDev: boolean): string {
  const directives: string[] = [
    "default-src 'self'",
    // 개발 모드의 React는 오류 스택 복원에 eval을 쓴다. 프로덕션에는 필요 없다.
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    // 개발 모드의 HMR은 웹소켓을 쓴다.
    `connect-src 'self'${isDev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self'",
    // upgrade-insecure-requests는 http://localhost 로 `next start`를 돌리는 로컬 실행을 깨서 넣지 않는다.
  ];
  return directives.join("; ");
}

// 앱이 쓰지 않는 브라우저 기능을 끈다. 클립보드는 쓰지 않지만 막지 않고 기본값을 둔다.
const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "serial=()",
  "bluetooth=()",
  "midi=()",
  "magnetometer=()",
  "gyroscope=()",
  "accelerometer=()",
  "interest-cohort=()",
].join(", ");

export interface HeaderEntry {
  key: string;
  value: string;
}

export function buildSecurityHeaders(isDev: boolean): HeaderEntry[] {
  const headers: HeaderEntry[] = [
    { key: "Content-Security-Policy", value: buildContentSecurityPolicy(isDev) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
  ];
  if (!isDev) {
    // preload와 includeSubDomains는 되돌리기 어려워서 넣지 않는다.
    headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
  }
  return headers;
}

// 교차 사이트 쓰기 요청(CSRF, 로그인 CSRF 포함)을 거르는 순수 판단 함수.
// 쿠키가 SameSite=Lax여도 로그인 같은 쿠키 없는 엔드포인트는 다른 사이트의 폼이 호출할 수 있어서 요청 쪽에서도 막는다.

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface SameOriginInput {
  method: string;
  /** Sec-Fetch-Site 헤더 값 */
  secFetchSite: string | null;
  /** Origin 헤더 값 */
  origin: string | null;
  /** Host 헤더 값 */
  host: string | null;
  /** X-Forwarded-Host 헤더 값 */
  forwardedHost: string | null;
}

export const CROSS_SITE_BODY = {
  code: "CROSS_SITE_REQUEST",
  // 화면마다 error 또는 detail 중 하나를 읽어서 둘 다 넣는다
  error: "다른 사이트에서 보낸 요청은 처리할 수 없어요.",
  detail: "다른 사이트에서 보낸 요청은 처리할 수 없어요.",
} as const;

/** 쓰기 요청을 통과시켜도 되면 true */
export function isAllowedWriteRequest(input: SameOriginInput): boolean {
  if (SAFE_METHODS.has(input.method.toUpperCase())) return true;

  // 최신 브라우저는 항상 Sec-Fetch-Site를 보내고 자바스크립트가 바꿀 수 없다. same-origin만 통과한다.
  if (input.secFetchSite !== null) {
    return input.secFetchSite.trim().toLowerCase() === "same-origin";
  }

  // Sec-Fetch-Site가 없는 구형 브라우저는 Origin의 host를 요청 host와 비교한다.
  if (input.origin !== null) {
    return originMatchesHost(input.origin, input.forwardedHost, input.host);
  }

  // 둘 다 없으면 브라우저가 아닌 클라이언트(curl, 서버 간 호출, 테스트)다.
  // CSRF는 사용자의 브라우저가 쿠키를 실어 보내는 공격이라 브라우저가 아니면 해당하지 않는다.
  // 브라우저는 교차 사이트 쓰기 요청에 Origin 또는 Sec-Fetch-Site 중 하나를 항상 붙인다.
  return true;
}

function originMatchesHost(origin: string, forwardedHost: string | null, host: string | null): boolean {
  let url: URL;
  try {
    // 샌드박스 iframe, 리다이렉트 뒤 요청 등에서 오는 "null"은 URL이 아니라서 여기서 거절된다.
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;

  // X-Forwarded-Host는 프록시가 붙이는 값이다. 브라우저의 교차 출처 요청에서 공격자 페이지는 이 헤더를 못 넣는다.
  // 폼은 헤더를 못 정하고, fetch로 넣으면 CORS 사전 요청이 필요한데 이 앱은 허용하지 않는다.
  // 헤더를 마음대로 정할 수 있는 클라이언트는 어차피 Origin도 지울 수 있어서 보호 수준이 달라지지 않는다.
  const expected = (forwardedHost?.split(",")[0] ?? host ?? "").trim().toLowerCase();
  if (!expected) return false;

  return stripDefaultPort(expected, url.protocol) === url.host;
}

// URL.host는 기본 포트(80, 443)를 떼므로 요청 쪽도 똑같이 맞춘다.
function stripDefaultPort(host: string, protocol: string): string {
  const defaultPort = protocol === "https:" ? ":443" : ":80";
  return host.endsWith(defaultPort) ? host.slice(0, -defaultPort.length) : host;
}

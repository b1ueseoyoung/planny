// 답이 오지 않는 요청을 끊는 fetch.
// React Native의 네트워크 계층은 시간 제한이 없어서, 연결이 끊기는 순간에 보낸 요청은 성공도 실패도 하지 않는다.
// 그러면 저장하지 못한 변경이 동기화 대기열에 들어가지 못하고 화면에도 알릴 수 없다.

import type { FetchLike } from "../auth/token-refresher";

/** 기록 하나를 주고받는 요청. 서버가 토큰 갱신 재시도를 받아 주는 시간(30초)보다 짧아야 한다 */
export const REQUEST_TIMEOUT_MS = 15_000;
/** 기록 전체를 주고받거나 AI의 답을 기다리는 요청 */
export const LONG_REQUEST_TIMEOUT_MS = 60_000;

const LONG_REQUEST_PATHS = [
  "/api/v1/app-data",
  "/api/predict",
  "/api/parse-expense",
  "/api/parse-receipt",
  "/api/chat",
  "/api/insights/summary",
];

export function requestTimeoutMs(url: string): number {
  return LONG_REQUEST_PATHS.some((path) => url.endsWith(path)) ? LONG_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

export function withTimeout(doFetch: FetchLike, timeoutFor: (url: string) => number = requestTimeoutMs): FetchLike {
  return async (url, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutFor(url));
    try {
      const res = await doFetch(url, { ...init, signal: controller.signal });
      // 응답 머리만 오고 본문이 멈출 수도 있으므로, 본문까지 받은 뒤에 시간을 멈춘다
      const body = await res.text();
      return new Response(body === "" ? null : body, { status: res.status, headers: res.headers });
    } finally {
      clearTimeout(timer);
    }
  };
}

export const timedFetch: FetchLike = withTimeout((url, init) => globalThis.fetch(url, init));

// 리프레시 토큰 갱신을 프로세스 안에서 한 번만 하도록 묶는 순수 모듈(cookies()를 쓰지 않아 테스트할 수 있다).
// 서버의 리프레시 토큰은 한 번 쓰면 바뀌고, 쓴 토큰이 다시 오면 탈취로 보고 로그인 전체를 폐기한다.
// 주의: 이 공유는 한 Node 프로세스 안에서만 통한다. 서버를 여러 대로 늘리면 공유 저장소(Redis 등)나 세션 고정이 필요하다.
import { createHash } from "node:crypto";

export interface TokenPair {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  refreshToken: string;
  refreshTokenExpiresIn: number;
}

export type RefreshOutcome =
  | { kind: "ok"; tokens: TokenPair }
  /** 서버가 토큰을 거절함(400/401): 다시 로그인해야 한다 */
  | { kind: "rejected" }
  /** 네트워크 오류, 5xx, 429, 잘못된 응답: 쿠키를 두고 나중에 다시 시도한다 */
  | { kind: "transient"; detail: string };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface TokenRefresherOptions {
  fetchImpl?: FetchLike;
  /** 성공 결과를 재사용하는 시간(ms) */
  ttlMs?: number;
  timeoutMs?: number;
}

interface Entry {
  promise: Promise<RefreshOutcome>;
  /** 성공했을 때의 새 리프레시 토큰 해시(로그아웃 때 찾기 위함) */
  newTokenHash?: string;
  timer?: ReturnType<typeof setTimeout>;
  revoked: boolean;
}

export const REFRESH_REUSE_TTL_MS = 10_000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isTokenPair(value: unknown): value is TokenPair {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.accessToken === "string" &&
    v.accessToken.length > 0 &&
    typeof v.refreshToken === "string" &&
    v.refreshToken.length > 0 &&
    typeof v.expiresIn === "number" &&
    typeof v.refreshTokenExpiresIn === "number"
  );
}

export function createTokenRefresher(options: TokenRefresherOptions = {}) {
  const ttlMs = options.ttlMs ?? REFRESH_REUSE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const doFetch: FetchLike = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  // 키는 토큰 원문이 아니라 SHA-256 해시다.
  const entries = new Map<string, Entry>();

  function drop(key: string, entry: Entry) {
    if (entry.timer) clearTimeout(entry.timer);
    if (entries.get(key) === entry) entries.delete(key);
  }

  async function callServer(
    baseUrl: string,
    refreshToken: string,
    clientIpHeaders: Record<string, string>,
  ): Promise<RefreshOutcome> {
    try {
      const res = await doFetch(`${baseUrl}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...clientIpHeaders },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 400 || res.status === 401) return { kind: "rejected" };
      if (!res.ok) return { kind: "transient", detail: "인증 서버가 일시적으로 응답하지 않아요." };
      const json: unknown = await res.json().catch(() => null);
      if (!isTokenPair(json)) return { kind: "transient", detail: "인증 서버 응답이 올바르지 않아요." };
      return { kind: "ok", tokens: json };
    } catch {
      return { kind: "transient", detail: "인증 서버에 연결할 수 없어요." };
    }
  }

  /**
   * 같은 리프레시 토큰의 갱신은 진행 중이면 합치고, 성공 직후 ttl 동안은 결과를 재사용한다.
   * clientIpHeaders를 넘기면 서버의 보안 기록에 Next 서버가 아니라 실제 사용자 주소가 남는다.
   */
  function refresh(
    baseUrl: string,
    refreshToken: string,
    clientIpHeaders: Record<string, string> = {},
  ): Promise<RefreshOutcome> {
    const key = hashToken(refreshToken);
    const existing = entries.get(key);
    if (existing) return existing.promise;

    const entry: Entry = { revoked: false, promise: undefined as unknown as Promise<RefreshOutcome> };
    entry.promise = (async () => {
      const outcome = await callServer(baseUrl, refreshToken, clientIpHeaders);
      if (entry.revoked) {
        // 갱신 도중 로그아웃됐다면 새로 받은 토큰도 폐기하고 세션을 되살리지 않는다.
        if (outcome.kind === "ok") {
          void upstreamLogout(baseUrl, outcome.tokens.refreshToken);
        }
        drop(key, entry);
        return { kind: "rejected" } as RefreshOutcome;
      }
      if (outcome.kind === "ok") {
        entry.newTokenHash = hashToken(outcome.tokens.refreshToken);
        // 항목은 ttl 뒤 반드시 지운다. unref라 프로세스 종료를 막지 않는다.
        entry.timer = setTimeout(() => drop(key, entry), ttlMs);
        entry.timer.unref?.();
      } else {
        drop(key, entry);
      }
      return outcome;
    })();
    entries.set(key, entry);
    return entry.promise;
  }

  async function upstreamLogout(baseUrl: string, refreshToken: string) {
    try {
      await doFetch(`${baseUrl}/api/v1/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      // 폐기 요청이 실패해도 새 토큰은 어느 쿠키에도 설정되지 않는다.
    }
  }

  /**
   * 로그아웃: 이 토큰과 이어진 갱신 항목을 모두 비우고 진행 중인 갱신은 결과를 폐기하게 한다.
   * ttl 안에 여러 번 갱신됐으면(R0→R1→R2) R2로 로그아웃해도 R0의 결과까지 지워야 세션이 되살아나지 않는다.
   */
  function invalidate(refreshToken: string) {
    const family = new Set([hashToken(refreshToken)]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const [key, entry] of entries) {
        const next = entry.newTokenHash;
        if (!family.has(key) && !(next && family.has(next))) continue;
        for (const hash of next ? [key, next] : [key]) {
          if (!family.has(hash)) {
            family.add(hash);
            grew = true;
          }
        }
      }
    }
    for (const [key, entry] of [...entries]) {
      if (!family.has(key)) continue;
      entry.revoked = true;
      drop(key, entry);
    }
  }

  return { refresh, invalidate, size: () => entries.size };
}

export const tokenRefresher = createTokenRefresher();

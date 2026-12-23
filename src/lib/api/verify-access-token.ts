// Next.js AI API에서 Spring Boot가 발급한 ES256 액세스 토큰(JWT)을 검증한다.
// - 모바일 앱: Authorization: Bearer <accessToken>
// - 웹 브라우저: httpOnly 쿠키(planny_access_token, 만료 시 planny_refresh_token으로 1회 갱신)
// 외부 라이브러리 없이 Node 내장 crypto로 /.well-known/jwks.json 공개 키를 검증한다.
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto";
import { forwardedClientIpHeaders } from "@/lib/api/rate-limit";
import { getServerBaseUrl, readAuthCookies, setAuthCookies } from "@/lib/server-bff";
import { tokenRefresher } from "@/lib/bff/token-refresh";

const EXPECTED_ISSUER = "planny";
const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const JWKS_TIMEOUT_MS = 5_000;

interface JwkEntry extends JsonWebKey {
  kid?: string;
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
}

interface CachedJwks {
  keys: { kid?: string; key: KeyObject }[];
  fetchedAt: number;
}

export type AccessTokenCheck =
  | { status: "authenticated"; userId: string; accessToken: string }
  | { status: "unauthenticated"; reason: "missing" | "invalid"; hasBearerHeader: boolean }
  | { status: "server-not-configured" };

export interface JwtVerifierOptions {
  jwksUrl: string;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  issuer?: string;
  cacheTtlMs?: number;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const json = Buffer.from(segment, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/** ES256 JWKS 공개 키 캐시와 검증기를 만든다 (순수 테스트 가능) */
export function createJwtVerifier(options: JwtVerifierOptions) {
  const doFetch = options.fetchImpl ?? ((input: string, init?: RequestInit) => globalThis.fetch(input, init));
  const now = options.now ?? Date.now;
  const issuer = options.issuer ?? EXPECTED_ISSUER;
  const cacheTtlMs = options.cacheTtlMs ?? JWKS_CACHE_TTL_MS;

  let cache: CachedJwks | null = null;
  let inFlight: Promise<CachedJwks | null> | null = null;

  async function loadJwks(forceRefresh = false): Promise<CachedJwks | null> {
    const currentTime = now();
    if (!forceRefresh && cache && currentTime - cache.fetchedAt < cacheTtlMs) {
      return cache;
    }
    if (inFlight && !forceRefresh) return inFlight;

    const task = (async (): Promise<CachedJwks | null> => {
      try {
        const res = await doFetch(options.jwksUrl, {
          cache: "no-store",
          signal: AbortSignal.timeout(JWKS_TIMEOUT_MS),
        });
        if (!res.ok) return cache;
        const json = (await res.json()) as { keys?: JwkEntry[] };
        if (!Array.isArray(json.keys)) return cache;
        const keys: { kid?: string; key: KeyObject }[] = [];
        for (const entry of json.keys) {
          if (entry.kty !== "EC" || entry.crv !== "P-256" || !entry.x || !entry.y) continue;
          try {
            const key = createPublicKey({
              key: { kty: "EC", crv: "P-256", x: entry.x, y: entry.y },
              format: "jwk",
            });
            keys.push({ kid: entry.kid, key });
          } catch {
            // 잘못된 JWK 항목은 건너뛴다
          }
        }
        cache = { keys, fetchedAt: now() };
        return cache;
      } catch {
        return cache;
      }
    })();

    inFlight = task;
    try {
      return await task;
    } finally {
      if (inFlight === task) inFlight = null;
    }
  }

  async function verifyToken(token: string): Promise<string | null> {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [rawHeader, rawPayload, rawSig] = parts;
    if (!rawHeader || !rawPayload || !rawSig) return null;

    const header = decodeBase64UrlJson(rawHeader);
    const payload = decodeBase64UrlJson(rawPayload);
    if (!header || !payload) return null;
    if (header.alg !== "ES256") return null;
    if (payload.iss !== issuer) return null;
    if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;
    if (typeof payload.exp !== "number") return null;

    const nowSec = now() / 1000;
    if (payload.exp <= nowSec) return null;
    if (typeof payload.nbf === "number" && payload.nbf > nowSec) return null;

    const kid = typeof header.kid === "string" ? header.kid : undefined;
    let jwks = await loadJwks(false);
    if (!jwks || jwks.keys.length === 0) return null;

    let candidates = kid ? jwks.keys.filter((k) => k.kid === kid) : jwks.keys;
    if (candidates.length === 0 && kid) {
      // 키 로테이션 직후일 수 있으므로 1회 강제 갱신해 확인한다
      jwks = await loadJwks(true);
      candidates = jwks ? jwks.keys.filter((k) => k.kid === kid) : [];
    }
    if (candidates.length === 0) return null;

    const signingInput = Buffer.from(`${rawHeader}.${rawPayload}`, "utf8");
    const signature = Buffer.from(rawSig, "base64url");

    for (const candidate of candidates) {
      try {
        const valid = verify(
          "sha256",
          signingInput,
          { key: candidate.key, dsaEncoding: "ieee-p1363" },
          signature,
        );
        if (valid) return payload.sub;
      } catch {
        // 다음 후보 키 시도
      }
    }
    return null;
  }

  return { verifyToken };
}

const verifiers = new Map<string, ReturnType<typeof createJwtVerifier>>();

function verifierFor(baseUrl: string) {
  let v = verifiers.get(baseUrl);
  if (!v) {
    v = createJwtVerifier({ jwksUrl: `${baseUrl}/.well-known/jwks.json` });
    verifiers.set(baseUrl, v);
  }
  return v;
}

/**
 * 요청이 로그인한 사용자의 유효한 액세스 토큰을 갖고 있는지 확인한다.
 * - PLANNY_SERVER_URL이 설정되지 않은 로컬 단독 실행에서는 server-not-configured를 돌려준다.
 * - Authorization: Bearer 헤더가 있으면 그 토큰을 검증한다(모바일 앱).
 * - 없으면 웹 httpOnly 쿠키를 확인하고, 액세스 쿠키가 만료됐으면 리프레시 쿠키로 1회 갱신해 본다.
 */
export async function verifyAiRequestAuth(request: Request): Promise<AccessTokenCheck> {
  const baseUrl = getServerBaseUrl();
  if (!baseUrl) {
    return { status: "server-not-configured" };
  }

  const verifier = verifierFor(baseUrl);
  const bearer = extractBearerToken(request);
  if (bearer !== null) {
    const userId = await verifier.verifyToken(bearer);
    return userId
      ? { status: "authenticated", userId, accessToken: bearer }
      : { status: "unauthenticated", reason: "invalid", hasBearerHeader: true };
  }

  // 웹 브라우저 요청: httpOnly 쿠키 확인
  let accessToken: string | null = null;
  let refreshToken: string | null = null;
  try {
    const cookieTokens = await readAuthCookies();
    accessToken = cookieTokens.accessToken;
    refreshToken = cookieTokens.refreshToken;
  } catch {
    return { status: "unauthenticated", reason: "missing", hasBearerHeader: false };
  }

  if (accessToken) {
    const userId = await verifier.verifyToken(accessToken);
    if (userId) return { status: "authenticated", userId, accessToken };
  }

  if (refreshToken) {
    const refreshed = await tokenRefresher.refresh(baseUrl, refreshToken, forwardedClientIpHeaders(request));
    if (refreshed.kind === "ok") {
      await setAuthCookies(refreshed.tokens).catch(() => undefined);
      const userId = await verifier.verifyToken(refreshed.tokens.accessToken);
      if (userId) return { status: "authenticated", userId, accessToken: refreshed.tokens.accessToken };
    }
  }

  return {
    status: "unauthenticated",
    reason: accessToken || refreshToken ? "invalid" : "missing",
    hasBearerHeader: false,
  };
}

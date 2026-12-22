// API 라우트 공통: 의존성 없는 메모리 기반 요청 제한기와 클라이언트 주소 해석.
// 주의: 이 제한은 프로세스 하나의 메모리에만 있어요. 서버를 여러 대로 늘리거나 서버리스(인스턴스가
// 수시로 새로 뜨는 환경)로 배포하면 인스턴스마다 따로 세므로, 그때는 Redis 같은 공용 저장소가 필요해요.

export interface RateLimitResult {
  allowed: boolean;
  /** 막혔을 때 다시 시도해도 되는 시점까지 남은 초 (허용이면 0) */
  retryAfterSec: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  /** 서로 다른 키를 동시에 기억하는 최대 개수 */
  maxKeys: number;
  /** 테스트에서 시계를 바꿔 끼우기 위한 주입점 */
  now?: () => number;
}

export interface RateLimiter {
  check(key: string, limit: number): RateLimitResult;
}

interface Entry {
  count: number;
  resetAt: number;
}

// 키가 가득 찼을 때 새 키들이 함께 쓰는 칸. 이름이 주소 키와 겹치지 않게 공백을 넣는다.
const OVERFLOW_KEY = " overflow";

/**
 * 고정 창 방식 제한기.
 * 키 상한에 닿으면 먼저 지난 항목을 지우고, 그래도 가득 차 있으면 기존 기록은 건드리지 않고
 * 새 키를 공용 "넘침" 칸 하나로 모아서 센다. 가장 오래된 기록을 밀어내는 방식은 공격자가
 * 가짜 키를 잔뜩 보내 다른 사람의 기록(과 제한)을 초기화할 수 있어서 쓰지 않는다.
 * 대신 넘침 칸은 같은 한도를 모두가 나눠 쓰므로, 상한에 닿은 동안의 새 접속자는 더 쉽게 막힌다(안전한 쪽으로 실패).
 */
export function createRateLimiter({ windowMs, maxKeys, now = Date.now }: RateLimiterOptions): RateLimiter {
  const entries = new Map<string, Entry>();
  let lastSweep = now();

  // 넘침 칸은 키 상한에 세지 않는다.
  function isFull() {
    return entries.size - (entries.has(OVERFLOW_KEY) ? 1 : 0) >= maxKeys;
  }

  function sweep(at: number) {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= at) entries.delete(key);
    }
    lastSweep = at;
  }

  return {
    check(key, limit) {
      const at = now();
      // 한 창에 한 번은 지난 항목을 치워서, 상한에 닿지 않아도 메모리가 계속 늘지 않게 한다.
      if (at - lastSweep >= windowMs) sweep(at);

      let slot = key;
      let entry = entries.get(slot);
      if (!entry && isFull()) {
        sweep(at);
        if (isFull()) {
          slot = OVERFLOW_KEY;
          entry = entries.get(slot);
        }
      }

      if (!entry || entry.resetAt <= at) {
        entry = { count: 0, resetAt: at + windowMs };
        entries.set(slot, entry);
      }
      if (entry.count >= limit) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - at) / 1000)) };
      }
      entry.count += 1;
      return { allowed: true, retryAfterSec: 0 };
    },
  };
}

// ── 클라이언트 주소 ─────────────────────────────────────────────

const MAX_ADDRESS_LENGTH = 64; // IPv6 문자열은 길어야 45자라서 이보다 긴 값은 정상 주소가 아니다.
export const UNKNOWN_ADDRESS = "unknown";

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function parseIpv4(text: string): number[] | null {
  const m = IPV4.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

/** IPv6 문자열을 16비트 8칸으로 푼다. 잘못된 형식이면 null */
function parseIpv6(text: string): number[] | null {
  let s = text;
  const tail = s.slice(s.lastIndexOf(":") + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4(tail);
    if (!v4) return null;
    s = `${s.slice(0, s.lastIndexOf(":") + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const toGroups = (part: string) => (part === "" ? [] : part.split(":"));
  const head = toGroups(halves[0]);
  const rest = halves.length === 2 ? toGroups(halves[1]) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...rest];
  const numbers = groups.map((g) => (/^[0-9a-fA-F]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return numbers.length === 8 && numbers.every((n) => !Number.isNaN(n)) ? numbers : null;
}

/** 주소 문자열 하나를 제한 키로 바꾼다. IPv4는 그대로, IPv6는 앞 64비트(/64)로 묶는다. */
export function normalizeAddress(raw: string): string {
  let text = raw.trim();
  if (!text || text.length > MAX_ADDRESS_LENGTH) return UNKNOWN_ADDRESS;

  // "[::1]:8080", "1.2.3.4:8080", "fe80::1%eth0" 같은 꾸밈을 벗긴다.
  const bracket = /^\[([^\]]+)\](?::\d+)?$/.exec(text);
  if (bracket) text = bracket[1];
  else if (/^[^:]+:\d+$/.test(text)) text = text.slice(0, text.indexOf(":"));
  text = text.split("%")[0];

  const v4 = parseIpv4(text);
  if (v4) return v4.join(".");

  const v6 = parseIpv6(text);
  if (!v6) return UNKNOWN_ADDRESS;
  // ::ffff:a.b.c.d (IPv4-mapped)는 같은 사람의 IPv4 주소로 센다.
  if (v6.slice(0, 5).every((n) => n === 0) && v6[5] === 0xffff) {
    return [v6[6] >> 8, v6[6] & 255, v6[7] >> 8, v6[7] & 255].join(".");
  }
  return `${v6.slice(0, 4).map((n) => n.toString(16)).join(":")}::/64`;
}

/**
 * 제한에 쓸 클라이언트 주소.
 * X-Forwarded-For는 가장 오른쪽 값만 믿는다. 가장 가까운 프록시가 붙인 값이라서, 왼쪽 값은 보낸 쪽이 마음대로 꾸밀 수 있다.
 * 다만 앞에 프록시가 없으면 이 헤더 전체를 보낸 쪽이 꾸밀 수 있어서 주소별 제한만으로는 막지 못한다.
 * 그래서 AI 호출에는 주소와 무관한 전체 한도를 함께 둔다. 헤더가 없거나 이상하면 "unknown" 한 칸으로 모아서 센다.
 */
export function getClientAddress(request: { headers: Pick<Headers, "get"> }): string {
  const header = request.headers.get("x-forwarded-for");
  if (!header || header.length > 2048) return UNKNOWN_ADDRESS;
  const last = header.slice(header.lastIndexOf(",") + 1);
  return normalizeAddress(last);
}

/**
 * Next.js BFF가 Spring 서버로 로그인·가입·토큰 갱신 요청을 넘길 때 실제 클라이언트 주소를 전달하는 헤더를 만든다.
 * - IPv6 `/64` 키는 표준 IPv6 리터럴(`::`)로 변환해 Spring의 IP 파서와 호환되게 한다.
 * - `PLANNY_AUTH_RATE_LIMIT_BFF_SECRET`(또는 `PLANNY_AUTH_BFF_SECRET`)가 설정돼 있으면
 *   공유 비밀키와 `X-Planny-Client-Ip`를 함께 보내, Vercel처럼 BFF 아웃바운드 IP가 고정되지 않는 환경에서도
 *   Spring 서버가 실제 클라이언트 주소를 안전하게 신뢰할 수 있게 한다.
 * - 신뢰 프록시(`trusted-proxies`) 구성도 함께 동작하도록 `X-Forwarded-For`도 포함한다.
 */
export function forwardedClientIpHeaders(request: { headers: Pick<Headers, "get"> }): Record<string, string> {
  const address = getClientAddress(request);
  if (address === UNKNOWN_ADDRESS) return {};
  const ipLiteral = address.endsWith("/64") ? address.slice(0, -3) : address;
  const headers: Record<string, string> = { "X-Forwarded-For": ipLiteral };
  const secret =
    process.env.PLANNY_AUTH_RATE_LIMIT_BFF_SECRET?.trim() || process.env.PLANNY_AUTH_BFF_SECRET?.trim();
  if (secret) {
    headers["X-Planny-Bff-Secret"] = secret;
    headers["X-Planny-Client-Ip"] = ipLiteral;
  }
  return headers;
}

// ── 로그인·가입 제한 ────────────────────────────────────────────

const MAX_KEYS = 10_000;

const loginLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxKeys: MAX_KEYS });
const signupLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, maxKeys: MAX_KEYS });

export const LOGIN_LIMIT = 30; // 주소별 15분
export const SIGNUP_LIMIT = 10; // 주소별 1시간

/** 한도를 넘으면 429 응답을, 아니면 null을 돌려준다. */
export function tooManyRequests(result: RateLimitResult): Response | null {
  if (result.allowed) return null;
  return Response.json(
    { code: "TOO_MANY_REQUESTS", detail: "요청이 너무 많아요. 잠시 뒤에 다시 시도해 주세요." },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } },
  );
}

export function limitLogin(request: Request, limiter: RateLimiter = loginLimiter): Response | null {
  return tooManyRequests(limiter.check(getClientAddress(request), LOGIN_LIMIT));
}

export function limitSignup(request: Request, limiter: RateLimiter = signupLimiter): Response | null {
  return tooManyRequests(limiter.check(getClientAddress(request), SIGNUP_LIMIT));
}

// ── AI 호출 제한 ────────────────────────────────────────────────

const DEFAULT_AI_PER_MINUTE = 20;
const DEFAULT_AI_DAILY = 1000;

/** 양의 정수 문자열만 받고, 비어 있거나 잘못된 값이면 기본값을 쓴다. */
export function readLimitEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export interface AiGateOptions {
  now?: () => number;
  maxKeys?: number;
}

export interface AiGate {
  /** 요청 하나에 대한 allowAi 콜백. 실제로 AI를 부르기 직전에 호출하고, 같은 요청에서는 한 번만 센다. */
  forRequest(request: Request): () => boolean;
}

/**
 * 하루 기준은 "첫 호출부터 24시간 고정 창"으로 한다. 시간대 계산이 필요 없어 가장 단순하다.
 * 주소별 한도에 걸린 요청은 전체 한도를 쓰지 않는다(주소별을 먼저 확인).
 */
export function createAiGate({ now = Date.now, maxKeys = MAX_KEYS }: AiGateOptions = {}): AiGate {
  const perAddress = createRateLimiter({ windowMs: 60 * 1000, maxKeys, now });
  const daily = createRateLimiter({ windowMs: 24 * 60 * 60 * 1000, maxKeys: 1, now });
  return {
    forRequest(request) {
      const address = getClientAddress(request);
      let decided: boolean | null = null;
      return () => {
        if (decided !== null) return decided;
        decided =
          perAddress.check(address, readLimitEnv("AI_RATE_LIMIT_PER_MINUTE", DEFAULT_AI_PER_MINUTE)).allowed &&
          daily.check("all", readLimitEnv("AI_DAILY_LIMIT", DEFAULT_AI_DAILY)).allowed;
        return decided;
      };
    },
  };
}

const defaultAiGate = createAiGate();

export function aiAllowanceFor(request: Request): () => boolean {
  return defaultAiGate.forRequest(request);
}

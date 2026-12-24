// 모바일 결제 문자·알림 파서.
// 1) 기기 안에서 @planny/core/expense-paste 규칙 파서를 먼저 실행해 오프라인·비로그인에서도 즉시 추출한다.
// 2) 규칙 파서가 못 찾았고 로그인 + AI 서버 주소가 있을 때만 Bearer 토큰으로 /api/parse-expense AI 보조 추출을 시도한다.
// 3) 비로그인 상태에서는 어떤 경우에도 문자 원문을 서버로 보내지 않는다.

import { parseExpenseText, type ParsedExpenseItem } from "@planny/core/expense-paste";
import { CATEGORIES, type CalendarEvent, type ISODate } from "@planny/core/types";
import type { FetchLike, SingleFlightRefresher } from "../auth/token-refresher";
import type { SecureTokenStore } from "../auth/token-store";
import { timedFetch } from "./fetch-with-timeout";
import { normalizeApiBaseUrl } from "./mobile-api";

const MAX_PASTE_TEXT_LENGTH = 4000;
const MAX_EVENTS_FOR_MATCH = 200;
const CATEGORY_SET: ReadonlySet<string> = new Set(CATEGORIES);

export type ExpenseMatchEvent = Pick<CalendarEvent, "id" | "title" | "startDate" | "endDate" | "location">;

export interface MobileParseExpenseRequest {
  text: string;
  defaultDate: ISODate;
  events: readonly ExpenseMatchEvent[];
}

export interface MobileParseExpenseResponse {
  items: ParsedExpenseItem[];
  skippedCancelled: number;
  source: "rules" | "ai";
}

export interface MobileExpenseParserOptions {
  aiBaseUrl: string | null | undefined;
  tokenStore: SecureTokenStore;
  refresher?: SingleFlightRefresher | null;
  fetchImpl?: FetchLike;
}

function isParsedItem(value: unknown): value is ParsedExpenseItem {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.date === "string" &&
    typeof v.merchant === "string" &&
    v.merchant.trim().length > 0 &&
    typeof v.amount === "number" &&
    Number.isFinite(v.amount) &&
    v.amount > 0 &&
    typeof v.category === "string" &&
    CATEGORY_SET.has(v.category)
  );
}

export function createMobileExpenseParser(options: MobileExpenseParserOptions) {
  const aiBaseUrl = normalizeApiBaseUrl(options.aiBaseUrl);
  const { tokenStore, refresher = null } = options;
  const doFetch: FetchLike = options.fetchImpl ?? timedFetch;

  async function callAiParser(
    text: string,
    defaultDate: ISODate,
    events: readonly ExpenseMatchEvent[],
    accessToken: string,
  ): Promise<Response> {
    return doFetch(`${aiBaseUrl}/api/parse-expense`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        text: text.slice(0, MAX_PASTE_TEXT_LENGTH),
        defaultDate,
        events: events.slice(0, MAX_EVENTS_FOR_MATCH).map((e) => ({
          id: e.id,
          title: e.title,
          startDate: e.startDate,
          endDate: e.endDate,
          location: e.location,
        })),
      }),
    });
  }

  return async function parseExpense(
    req: MobileParseExpenseRequest,
    authenticated: boolean,
  ): Promise<MobileParseExpenseResponse> {
    const trimmed = req.text.trim();
    if (!trimmed) {
      return { items: [], skippedCancelled: 0, source: "rules" };
    }

    // 1) 기기 내 규칙 파서 우선 (즉시 실행, 무료, 네트워크 미사용)
    const local = parseExpenseText(trimmed, req.defaultDate, req.events);
    if (local.items.length > 0 || !authenticated || !aiBaseUrl) {
      return {
        items: local.items,
        skippedCancelled: local.skippedCancelled,
        source: "rules",
      };
    }

    // 2) 로그인 + AI 서버 설정 시에만 규칙으로 못 찾은 문자 보조 추출
    const tokens = await tokenStore.read().catch(() => null);
    if (!tokens) {
      return { items: [], skippedCancelled: local.skippedCancelled, source: "rules" };
    }

    let accessToken = tokens.accessToken;
    if (!accessToken && refresher) {
      const refreshed = await refresher.refresh();
      if (refreshed.kind !== "ok") {
        return { items: [], skippedCancelled: local.skippedCancelled, source: "rules" };
      }
      accessToken = refreshed.tokens.accessToken;
    }

    let res: Response;
    try {
      res = await callAiParser(trimmed, req.defaultDate, req.events, accessToken);
    } catch {
      return { items: [], skippedCancelled: local.skippedCancelled, source: "rules" };
    }

    if (res.status === 401 && refresher) {
      const refreshed = await refresher.refresh(accessToken);
      if (refreshed.kind === "ok") {
        try {
          res = await callAiParser(trimmed, req.defaultDate, req.events, refreshed.tokens.accessToken);
        } catch {
          return { items: [], skippedCancelled: local.skippedCancelled, source: "rules" };
        }
      }
    }

    if (!res.ok) {
      return { items: [], skippedCancelled: local.skippedCancelled, source: "rules" };
    }

    const json: unknown = await res.json().catch(() => null);
    if (!json || typeof json !== "object") {
      return { items: [], skippedCancelled: local.skippedCancelled, source: "rules" };
    }
    const payload = json as { items?: unknown; skippedCancelled?: unknown; source?: unknown };
    const items = Array.isArray(payload.items) ? payload.items.filter(isParsedItem) : [];
    const skippedCancelled =
      typeof payload.skippedCancelled === "number" ? payload.skippedCancelled : local.skippedCancelled;
    return {
      items,
      skippedCancelled,
      source: payload.source === "ai" && items.length > 0 ? "ai" : "rules",
    };
  };
}

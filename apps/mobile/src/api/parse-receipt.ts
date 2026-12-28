// 모바일 영수증 사진 인식 클라이언트 (POST /api/parse-receipt).
// - 비로그인 상태에서는 사진을 서버로 전송하지 않고 안내 문구를 돌려준다.
// - 로그인 + AI 서버 설정 시 Bearer 토큰 + 401 1회 갱신 + 60초 타임아웃으로 영수증을 인식하고 잔여 크레딧을 반환한다.

import type { ParsedExpenseItem } from "@planny/core/expense-paste";
import { CATEGORIES, type CalendarEvent, type Category, type ISODate } from "@planny/core/types";
import type { FetchLike, SingleFlightRefresher } from "../auth/token-refresher";
import type { SecureTokenStore } from "../auth/token-store";
import type { MobileAiCreditSummary } from "./ai-credits";
import { timedFetch } from "./fetch-with-timeout";
import { normalizeApiBaseUrl } from "./mobile-api";

export type ReceiptMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface MobileParseReceiptRequest {
  imageBase64: string;
  mimeType?: string | null;
  defaultDate: ISODate;
  events: readonly Pick<CalendarEvent, "id" | "title" | "startDate" | "endDate" | "location">[];
}

export interface MobileParseReceiptResponse {
  items: ParsedExpenseItem[];
  source: "ai" | "rules";
  notice: string | null;
  credits?: MobileAiCreditSummary;
}

export interface MobileReceiptParserOptions {
  aiBaseUrl: string | null | undefined;
  tokenStore: SecureTokenStore;
  refresher?: SingleFlightRefresher | null;
  fetchImpl?: FetchLike;
}

const VALID_CATEGORIES = new Set<string>(CATEGORIES);
const MAX_BASE64_CHARS = 3_500_000;

export function normalizeReceiptMimeType(raw: string | null | undefined): ReceiptMimeType {
  const lower = raw?.trim().toLowerCase() ?? "";
  if (lower === "image/png") return "image/png";
  if (lower === "image/webp") return "image/webp";
  return "image/jpeg";
}

function isCreditSummary(value: unknown): value is MobileAiCreditSummary {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.monthlyLimit === "number" &&
    typeof v.monthlyUsed === "number" &&
    typeof v.monthlyRemaining === "number" &&
    typeof v.resetDate === "string" &&
    typeof v.dailyPredictLimit === "number" &&
    typeof v.dailyPredictUsed === "number" &&
    typeof v.dailyPredictRemaining === "number"
  );
}

function isParsedItem(raw: unknown): raw is ParsedExpenseItem {
  if (!raw || typeof raw !== "object") return false;
  const item = raw as Record<string, unknown>;
  return (
    typeof item.date === "string" &&
    typeof item.merchant === "string" &&
    item.merchant.trim().length > 0 &&
    typeof item.amount === "number" &&
    Number.isFinite(item.amount) &&
    item.amount > 0 &&
    typeof item.category === "string" &&
    VALID_CATEGORIES.has(item.category)
  );
}

function emptyResult(notice: string, credits?: MobileAiCreditSummary): MobileParseReceiptResponse {
  return {
    items: [],
    source: "rules",
    notice,
    ...(credits ? { credits } : {}),
  };
}

export function createMobileReceiptParser(options: MobileReceiptParserOptions) {
  const aiBaseUrl = normalizeApiBaseUrl(options.aiBaseUrl);
  const { tokenStore, refresher = null } = options;
  const doFetch: FetchLike = options.fetchImpl ?? timedFetch;

  async function postReceipt(
    req: MobileParseReceiptRequest,
    imageBase64: string,
    mimeType: ReceiptMimeType,
    accessToken: string,
  ): Promise<Response> {
    return doFetch(`${aiBaseUrl}/api/parse-receipt`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        imageBase64,
        mimeType,
        defaultDate: req.defaultDate,
        events: req.events.slice(0, 200).map((e) => ({
          id: e.id,
          title: e.title,
          startDate: e.startDate,
          endDate: e.endDate,
          location: e.location,
        })),
      }),
    });
  }

  return async function parseReceipt(
    req: MobileParseReceiptRequest,
    authenticated: boolean,
  ): Promise<MobileParseReceiptResponse> {
    const cleanBase64 = req.imageBase64.replace(/\s+/g, "");
    if (!cleanBase64) {
      return emptyResult("영수증 사진 데이터를 읽지 못했어요. 다시 촬영하거나 골라 주세요");
    }
    if (cleanBase64.length > MAX_BASE64_CHARS) {
      return emptyResult("사진 용량이 너무 커요. 해상도가 낮은 사진으로 다시 시도해 주세요");
    }

    if (!authenticated) {
      return emptyResult("로그인하면 영수증 사진에서 금액과 사용처를 자동으로 읽어와요");
    }

    if (!aiBaseUrl) {
      return emptyResult("AI 서버 주소가 설정되지 않아 영수증을 읽을 수 없어요. '직접 적기'를 이용해 주세요");
    }

    const tokens = await tokenStore.read().catch(() => null);
    if (!tokens) {
      return emptyResult("로그인 정보가 없어 영수증을 읽을 수 없어요. 다시 로그인해 주세요");
    }

    let accessToken = tokens.accessToken;
    if (!accessToken && refresher) {
      const refreshed = await refresher.refresh();
      if (refreshed.kind !== "ok") {
        return emptyResult("로그인 인증을 갱신하지 못했어요. 다시 로그인해 주세요");
      }
      accessToken = refreshed.tokens.accessToken;
    }

    const mimeType = normalizeReceiptMimeType(req.mimeType);
    let res: Response;
    try {
      res = await postReceipt(req, cleanBase64, mimeType, accessToken);
    } catch {
      return emptyResult("AI 서버에 연결하지 못했어요. 잠시 후 다시 시도하거나 '직접 적기'로 기록해 주세요");
    }

    if (res.status === 401 && refresher) {
      const refreshed = await refresher.refresh(accessToken);
      if (refreshed.kind === "ok") {
        try {
          res = await postReceipt(req, cleanBase64, mimeType, refreshed.tokens.accessToken);
        } catch {
          return emptyResult("AI 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요");
        }
      }
    }

    if (!res.ok) {
      if (res.status === 401) {
        return emptyResult("로그인 인증을 확인하지 못했어요. 다시 로그인해 주세요");
      }
      if (res.status === 413) {
        return emptyResult("영수증 사진 용량이 너무 커요. 조금 더 작게 촬영해 주세요");
      }
      return emptyResult("영수증 인식 서버가 잠시 응답하지 않아요. 크레딧은 차감되지 않았어요");
    }

    const json: unknown = await res.json().catch(() => null);
    if (!json || typeof json !== "object") {
      return emptyResult("영수증 인식 결과를 읽지 못했어요. 다시 시도해 주세요");
    }

    const raw = json as { items?: unknown; source?: unknown; notice?: unknown; credits?: unknown };
    const credits = isCreditSummary(raw.credits) ? raw.credits : undefined;
    const items = Array.isArray(raw.items)
      ? raw.items.filter(isParsedItem).map((item) => ({
          date: item.date,
          merchant: item.merchant.trim(),
          amount: Math.round(item.amount),
          category: item.category as Category,
          ...(typeof item.eventId === "string" ? { eventId: item.eventId } : {}),
          ...(typeof item.eventTitle === "string" ? { eventTitle: item.eventTitle } : {}),
        }))
      : [];

    if (items.length === 0) {
      return emptyResult(
        typeof raw.notice === "string" && raw.notice.trim().length > 0
          ? raw.notice
          : "영수증에서 결제 금액과 사용처를 찾지 못했어요. 크레딧은 차감되지 않았어요",
        credits,
      );
    }

    return {
      items,
      source: raw.source === "ai" ? "ai" : "rules",
      notice: typeof raw.notice === "string" ? raw.notice : null,
      ...(credits ? { credits } : {}),
    };
  };
}

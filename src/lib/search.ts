// 일정(제목·장소·함께한 사람·종류)과 지출(사용처·카테고리)을 한 번에 검색한다.
import type { AppData, CalendarEvent, Category, Transaction } from "./types";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "./categories";
import { eventCost } from "./forecast";

export type SearchScope = "all" | "events" | "transactions";

export interface SearchOptions {
  scope?: SearchScope;
  category?: Category | "all";
}

export interface SearchResult {
  events: CalendarEvent[];
  transactions: Transaction[];
  totalTransactionAmount: number;
  totalEventAmount: number;
}

function normalize(text: string): string {
  return text.trim().toLowerCase();
}

function matchesAllTerms(haystack: string, terms: string[]): boolean {
  if (terms.length === 0) return true;
  const lowered = haystack.toLowerCase();
  return terms.every((term) => lowered.includes(term));
}

export function searchAppData(data: AppData, query: string, options: SearchOptions = {}): SearchResult {
  const { scope = "all", category = "all" } = options;
  const terms = normalize(query)
    .split(/\s+/)
    .filter((t) => t.length > 0);

  const eventById = new Map(data.events.map((e) => [e.id, e]));

  let events: CalendarEvent[] = [];
  if (scope === "all" || scope === "events") {
    events = data.events
      .filter((e) => {
        if (category !== "all") {
          const hasCategory =
            e.prediction?.items.some((item) => item.category === category) ||
            data.transactions.some((t) => t.eventId === e.id && t.category === category);
          if (!hasCategory) return false;
        }
        const parts = [
          e.title,
          e.location ?? "",
          EVENT_TYPE_LABEL[e.eventType],
          ...(e.people ?? []),
          ...(e.prediction?.items.map((i) => `${i.label} ${CATEGORY_LABEL[i.category]}`) ?? []),
          e.startDate,
        ];
        return matchesAllTerms(parts.join(" "), terms);
      })
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }

  let transactions: Transaction[] = [];
  if (scope === "all" || scope === "transactions") {
    transactions = data.transactions
      .filter((t) => {
        if (category !== "all" && t.category !== category) return false;
        const linked = t.eventId ? eventById.get(t.eventId) : undefined;
        const parts = [
          t.merchant,
          CATEGORY_LABEL[t.category],
          t.date,
          linked?.title ?? "",
          linked?.location ?? "",
          ...(linked?.people ?? []),
        ];
        return matchesAllTerms(parts.join(" "), terms);
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  const totalTransactionAmount = transactions.reduce((sum, t) => sum + t.amount, 0);
  const totalEventAmount = events.reduce((sum, e) => sum + eventCost(data, e).amount, 0);

  return {
    events,
    transactions,
    totalTransactionAmount,
    totalEventAmount,
  };
}

/** 검색창 아래에 보여줄 빠른 검색어 추천 (최근 함께한 사람 · 자주 간 장소) */
export function buildQuickSearchChips(data: AppData): string[] {
  const chips: string[] = [];
  const seen = new Set<string>();
  const add = (label: string | null | undefined) => {
    const clean = label?.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    chips.push(clean);
  };

  for (const e of [...data.events].sort((a, b) => b.startDate.localeCompare(a.startDate))) {
    for (const person of e.people ?? []) add(person);
    add(e.location);
    if (chips.length >= 6) break;
  }

  return chips.slice(0, 6);
}

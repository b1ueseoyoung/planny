"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { IconCalendar, IconChevronRight, IconSearch, IconUsers, IconX } from "@tabler/icons-react";
import { CATEGORIES, type Category } from "@planny/core/types";
import { useAppData } from "@/lib/store";
import { buildQuickSearchChips, searchAppData, type SearchScope } from "@planny/core/search";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { formatDateKo, formatRangeKo } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { eventCost } from "@planny/core/forecast";
import { Card, CardTitle } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { CategoryIcon } from "@/components/ui/CategoryIcon";

const SCOPE_OPTIONS: { value: SearchScope; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "events", label: "일정" },
  { value: "transactions", label: "지출" },
];

export function SearchScreen() {
  const { data } = useAppData();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [category, setCategory] = useState<Category | "all">("all");

  const quickChips = useMemo(() => buildQuickSearchChips(data), [data]);
  const result = useMemo(
    () => searchAppData(data, query, { scope, category }),
    [data, query, scope, category],
  );

  const hasFilter = query.trim().length > 0 || category !== "all";

  return (
    <div>
      <PageHeader title="일정 · 지출 검색" subtitle="장소, 함께한 사람, 사용처로 바로 찾아보세요" backHref="/" />

      <div className="space-y-4 px-5">
        {/* 검색 입력창 */}
        <div className="flex items-center gap-2 rounded-2xl bg-surface px-3.5 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
          <IconSearch size={18} className="shrink-0 text-muted" aria-hidden />
          <label htmlFor="planny-search" className="sr-only">
            일정 또는 지출 검색어
          </label>
          <input
            id="planny-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="예: 성수동, 민지, 스타벅스, 배달"
            className="h-12 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="검색어 지우기"
              className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
            >
              <IconX size={15} aria-hidden />
            </button>
          )}
        </div>

        {/* 빠른 검색어 (최근 장소·함께한 사람) */}
        {quickChips.length > 0 && !query && (
          <div className="flex flex-wrap gap-1.5">
            {quickChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setQuery(chip)}
                className="rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-ink-2 ring-1 ring-line hover:text-ink"
              >
                #{chip}
              </button>
            ))}
          </div>
        )}

        {/* 범위 탭 + 카테고리 필터 */}
        <div role="tablist" aria-label="검색 범위" className="grid grid-cols-3 gap-1 rounded-2xl bg-surface-2 p-1">
          {SCOPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={scope === opt.value}
              onClick={() => setScope(opt.value)}
              className={`h-9 rounded-xl text-xs font-semibold transition ${
                scope === opt.value ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink-2"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="scroll-row -mx-5 flex gap-1.5 overflow-x-auto px-5 pb-1">
          <button
            type="button"
            aria-pressed={category === "all"}
            onClick={() => setCategory("all")}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${
              category === "all"
                ? "bg-primary-fill text-on-primary ring-primary-fill"
                : "bg-surface text-ink-2 ring-line hover:text-ink"
            }`}
          >
            전체 카테고리
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={category === cat}
              onClick={() => setCategory(cat)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition ${
                category === cat
                  ? "bg-primary-fill text-on-primary ring-primary-fill"
                  : "bg-surface text-ink-2 ring-line hover:text-ink"
              }`}
            >
              {CATEGORY_LABEL[cat]}
            </button>
          ))}
        </div>

        {/* 요약 바 */}
        <p className="px-1 text-xs text-muted" aria-live="polite">
          {hasFilter ? "검색 결과" : "전체 기록"} · 일정 <b className="text-ink">{result.events.length}건</b> · 지출{" "}
          <b className="text-ink">{result.transactions.length}건</b>
          {result.totalTransactionAmount > 0 && (
            <>
              {" "}
              (지출 합계 <b className="tabular-nums text-ink">{formatWon(result.totalTransactionAmount)}</b>)
            </>
          )}
        </p>

        {/* 일정 결과 */}
        {result.events.length > 0 && (
          <Card>
            <CardTitle>일정 ({result.events.length})</CardTitle>
            <ul className="space-y-2">
              {result.events.slice(0, 20).map((ev) => {
                const cost = eventCost(data, ev);
                return (
                  <li key={ev.id}>
                    <Link
                      href={`/events/${ev.id}`}
                      className="flex items-start justify-between gap-2 rounded-2xl bg-surface-2 p-3 transition hover:brightness-105"
                    >
                      <div className="min-w-0">
                        <p className="flex items-center gap-1 text-xs text-muted">
                          <IconCalendar size={12} aria-hidden />
                          {formatRangeKo(ev.startDate, ev.endDate)} · {EVENT_TYPE_LABEL[ev.eventType]}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 truncate text-sm font-semibold text-ink">
                          <span className="truncate">{ev.title}</span>
                          <IconChevronRight size={14} className="shrink-0 text-muted" aria-hidden />
                        </p>
                        {(ev.location || (ev.people && ev.people.length > 0)) && (
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2">
                            {ev.location && <span>{ev.location}</span>}
                            {ev.people && ev.people.length > 0 && (
                              <span className="inline-flex items-center gap-0.5">
                                <IconUsers size={11} aria-hidden />
                                {ev.people.join(", ")}
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                      {cost.kind !== "none" && (
                        <div className="shrink-0 text-right">
                          <p className="text-[11px] text-muted">{cost.kind === "actual" ? "실제" : "예상"}</p>
                          <p className="text-sm font-bold tabular-nums text-ink">{formatWon(cost.amount)}</p>
                        </div>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        {/* 지출 결과 */}
        {result.transactions.length > 0 && (
          <Card>
            <CardTitle>지출 ({result.transactions.length})</CardTitle>
            <ul className="divide-y divide-line">
              {result.transactions.slice(0, 30).map((tx) => (
                <li key={tx.id} className="py-2.5 first:pt-0 last:pb-0">
                  <Link href={`/?date=${tx.date}`} className="group flex items-center gap-3">
                    <CategoryIcon category={tx.category} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink group-hover:text-primary">{tx.merchant}</p>
                      <p className="text-xs text-muted">
                        {formatDateKo(tx.date, false)} · {CATEGORY_LABEL[tx.category]}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">
                      {formatWon(tx.amount)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {result.transactions.length > 30 && (
              <p className="mt-3 text-center text-xs text-muted">
                최근 30건만 표시했어요. 검색어를 더 구체적으로 입력해 보세요.
              </p>
            )}
          </Card>
        )}

        {result.events.length === 0 && result.transactions.length === 0 && (
          <Card>
            <p className="py-6 text-center text-sm text-muted">조건에 맞는 일정이나 지출이 없어요</p>
          </Card>
        )}
      </div>
    </div>
  );
}

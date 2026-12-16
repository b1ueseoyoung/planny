"use client";

import { useState } from "react";
import { CATEGORIES, type CalendarEvent, type Category, type ISODate, type Transaction } from "@planny/core/types";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { MAX_DATE, MIN_DATE, isSupportedDate } from "@planny/core/date";
import { Button } from "@/components/ui/Button";

const MAX_AMOUNT = 100_000_000;

export interface ExpenseFormValues {
  date: ISODate;
  amount: number;
  category: Category;
  merchant: string;
  eventId?: string;
}

/** 지출 한 건을 직접 기록하거나 수정하는 인라인 폼 */
export function ExpenseForm({
  defaultDate,
  initial,
  events = [],
  lockedEventId,
  submitLabel = "지출 기록",
  onSubmit,
  onCancel,
}: {
  defaultDate: ISODate;
  initial?: Transaction;
  /** 같은 날 선택할 수 있는 일정 목록 */
  events?: CalendarEvent[];
  /** 특정 일정에 고정으로 연결할 때 */
  lockedEventId?: string;
  submitLabel?: string;
  onSubmit: (values: ExpenseFormValues) => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState<ISODate>(initial?.date ?? defaultDate);
  const [amountText, setAmountText] = useState(initial ? String(initial.amount) : "");
  const [category, setCategory] = useState<Category>(initial?.category ?? "meal");
  const [merchant, setMerchant] = useState(initial?.merchant ?? "");
  const [eventId, setEventId] = useState<string>(lockedEventId ?? initial?.eventId ?? "");

  const amount = amountText ? Math.min(Number(amountText), MAX_AMOUNT) : 0;
  const valid = isSupportedDate(date) && amount > 0 && merchant.trim().length > 0;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    onSubmit({
      date,
      amount,
      category,
      merchant: merchant.trim().slice(0, 100),
      eventId: lockedEventId || eventId || undefined,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl bg-surface-2 p-3.5 ring-1 ring-line">
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-xs font-medium text-muted">금액</span>
          <div className="mt-1 flex items-center gap-1 rounded-xl bg-surface px-3 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
            <input
              type="text"
              inputMode="numeric"
              value={amountText ? Number(amountText).toLocaleString("ko-KR") : ""}
              onChange={(e) => setAmountText(e.target.value.replace(/\D/g, ""))}
              placeholder="12,000"
              className="h-10 min-w-0 flex-1 bg-transparent text-right text-sm font-semibold tabular-nums text-ink outline-none placeholder:text-muted"
            />
            <span className="text-xs text-muted">원</span>
          </div>
        </label>
        <label className="block">
          <span className="text-xs font-medium text-muted">날짜</span>
          <input
            type="date"
            value={date}
            min={MIN_DATE}
            max={MAX_DATE}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="mt-1 block h-10 w-full rounded-xl bg-surface px-2.5 text-sm text-ink ring-1 ring-line outline-none focus:ring-2 focus:ring-primary"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-xs font-medium text-muted">사용처 · 메모</span>
        <input
          type="text"
          value={merchant}
          maxLength={100}
          onChange={(e) => setMerchant(e.target.value)}
          placeholder="예: 성수 파스타, 스타벅스, 지하철"
          className="mt-1 block h-10 w-full rounded-xl bg-surface px-3 text-sm text-ink ring-1 ring-line outline-none placeholder:text-muted focus:ring-2 focus:ring-primary"
        />
      </label>

      <div>
        <span className="text-xs font-medium text-muted">카테고리</span>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(cat)}
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "bg-primary-fill text-on-primary"
                    : "bg-surface text-ink-2 ring-1 ring-line hover:text-ink"
                }`}
              >
                {CATEGORY_LABEL[cat]}
              </button>
            );
          })}
        </div>
      </div>

      {!lockedEventId && events.length > 0 && (
        <label className="block">
          <span className="text-xs font-medium text-muted">일정 연결 (선택)</span>
          <select
            value={eventId}
            onChange={(e) => setEventId(e.target.value)}
            className="mt-1 block h-10 w-full rounded-xl bg-surface px-3 text-sm text-ink ring-1 ring-line outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="">평소 생활비 (연결 안 함)</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onCancel} className="!h-9 !px-3 !text-xs">
          취소
        </Button>
        <Button type="submit" disabled={!valid} className="!h-9 !px-4 !text-xs">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

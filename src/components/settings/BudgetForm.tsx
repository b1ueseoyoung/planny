"use client";

import { useState } from "react";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { addMonths, formatMonthKo, monthKey } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

const PRESETS = [1_000_000, 1_200_000, 1_500_000];
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 한 달 생활비 예산 입력 + 특정 달(여행·명절 등) 맞춤 예산 관리 */
export function BudgetForm() {
  const { data, today, monthlyBudgets, setBudget, setMonthBudget, clearMonthBudget } = useAppData();
  const [draft, setDraft] = useState(String(data.budget));
  const [addingMonth, setAddingMonth] = useState(false);
  const [customMonth, setCustomMonth] = useState(() => addMonths(monthKey(today), 1));
  const [customAmount, setCustomAmount] = useState(String(data.budget));

  function update(raw: string) {
    const digits = raw.replace(/[^\d]/g, "");
    setDraft(digits);
    if (digits) setBudget(Number(digits));
  }

  const overrides = Object.entries(monthlyBudgets).sort(([a], [b]) => a.localeCompare(b));
  const canAddCustom = MONTH_PATTERN.test(customMonth) && customAmount.length > 0 && Number(customAmount) > 0;

  function handleAddCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!canAddCustom) return;
    setMonthBudget(customMonth, Number(customAmount));
    setAddingMonth(false);
  }

  return (
    <Card>
      <CardTitle>한 달 생활비 예산</CardTitle>
      <label htmlFor="monthly-budget" className="sr-only">
        한 달 생활비 예산 (원)
      </label>
      <div className="flex items-center gap-2 rounded-2xl bg-surface-2 px-4 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
        <input
          id="monthly-budget"
          inputMode="numeric"
          autoComplete="off"
          value={draft}
          onChange={(e) => update(e.target.value)}
          placeholder="1200000"
          className="h-12 min-w-0 flex-1 bg-transparent text-lg font-semibold text-ink outline-none placeholder:text-muted"
        />
        <span className="text-sm font-medium text-ink-2">원</span>
      </div>
      <p className="mt-2 text-sm text-ink-2" aria-live="polite">
        {!draft
          ? "금액을 입력해 주세요"
          : Number(draft) === 0
            ? "0원이에요 — 한 달 생활비 예산을 입력하면 남은 여유를 계산해 드려요"
            : formatWon(Number(draft))}
      </p>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {PRESETS.map((amount) => {
          const active = data.budget === amount;
          return (
            <button
              key={amount}
              type="button"
              aria-pressed={active}
              onClick={() => update(String(amount))}
              className={`h-10 rounded-xl text-sm font-semibold ring-1 transition ${
                active ? "bg-primary-fill text-on-primary ring-primary-fill" : "bg-surface-2 text-ink ring-line hover:brightness-95"
              }`}
            >
              {amount / 10_000}만
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted">월세·저축처럼 월급날 미리 빠지는 돈을 뺀, 한 달 동안 쓸 수 있는 돈을 넣어 주세요.</p>

      {/* 달별 맞춤 예산 */}
      <div className="mt-4 border-t border-line pt-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-ink">달마다 다른 예산</p>
            <p className="text-xs text-muted">여행이나 명절이 있는 달만 예산을 따로 정할 수 있어요.</p>
          </div>
          <Button
            variant="secondary"
            className="!h-8 shrink-0 !px-2.5 !text-xs"
            onClick={() => setAddingMonth((v) => !v)}
          >
            <IconPlus size={14} aria-hidden />
            달 추가
          </Button>
        </div>

        {addingMonth && (
          <form onSubmit={handleAddCustom} className="mt-3 space-y-2.5 rounded-2xl bg-surface-2 p-3 ring-1 ring-line">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs font-medium text-muted">적용할 달</span>
                <input
                  type="month"
                  value={customMonth}
                  onChange={(e) => setCustomMonth(e.target.value)}
                  className="mt-1 block h-10 w-full rounded-xl bg-surface px-2.5 text-sm text-ink ring-1 ring-line outline-none focus:ring-2 focus:ring-primary"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-muted">예산 금액</span>
                <div className="mt-1 flex items-center gap-1 rounded-xl bg-surface px-2.5 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={customAmount ? Number(customAmount).toLocaleString("ko-KR") : ""}
                    onChange={(e) => setCustomAmount(e.target.value.replace(/\D/g, ""))}
                    className="h-10 min-w-0 flex-1 bg-transparent text-right text-sm font-semibold tabular-nums text-ink outline-none"
                  />
                  <span className="text-xs text-muted">원</span>
                </div>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" className="!h-8 !px-3 !text-xs" onClick={() => setAddingMonth(false)}>
                취소
              </Button>
              <Button type="submit" disabled={!canAddCustom} className="!h-8 !px-3.5 !text-xs">
                저장
              </Button>
            </div>
          </form>
        )}

        {overrides.length > 0 && (
          <ul className="mt-3 space-y-2">
            {overrides.map(([month, amount]) => (
              <li
                key={month}
                className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-3 py-2 text-sm"
              >
                <span className="font-medium text-ink">{formatMonthKo(month)}</span>
                <div className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums text-ink">{formatWon(amount)}</span>
                  <button
                    type="button"
                    onClick={() => clearMonthBudget(month)}
                    aria-label={`${formatMonthKo(month)} 맞춤 예산 삭제`}
                    className="grid size-7 place-items-center rounded-lg text-muted hover:bg-surface hover:text-critical"
                  >
                    <IconTrash size={14} aria-hidden />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

"use client";

import { useState } from "react";
import { IconPlus, IconRepeat, IconTrash } from "@tabler/icons-react";
import { CATEGORIES, type Category } from "@planny/core/types";
import { useAppData } from "@/lib/store";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { formatWon } from "@planny/core/format";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CategoryIcon } from "@/components/ui/CategoryIcon";

const FIXED_CATEGORIES: Category[] = ["subscription", "lodging", "transport", "culture", "etc"];

/** 고정 지출(월세·통신비·구독) 관리. 등록하면 결제일 기준으로 월말 예측과 다가오는 지출에 반영된다. */
export function FixedExpenseSection() {
  const { fixedExpenses, addFixedExpense, updateFixedExpense, removeFixedExpense } = useAppData();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [amountText, setAmountText] = useState("");
  const [billingDay, setBillingDay] = useState("25");
  const [category, setCategory] = useState<Category>("subscription");

  const activeTotal = fixedExpenses.filter((f) => f.active).reduce((sum, f) => sum + f.amount, 0);
  const amount = amountText ? Number(amountText) : 0;
  const day = Number(billingDay);
  const canAdd = title.trim().length > 0 && amount > 0 && Number.isInteger(day) && day >= 1 && day <= 31;

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!canAdd) return;
    addFixedExpense({
      title: title.trim().slice(0, 60),
      amount,
      billingDay: day,
      category,
      active: true,
    });
    setTitle("");
    setAmountText("");
    setBillingDay("25");
    setCategory("subscription");
    setOpen(false);
  }

  return (
    <Card>
      <CardTitle
        right={
          <Button variant="secondary" className="!h-8 !px-2.5 !text-xs" onClick={() => setOpen((v) => !v)}>
            <IconPlus size={14} aria-hidden />
            추가
          </Button>
        }
      >
        고정 지출 관리
      </CardTitle>

      {open && (
        <form onSubmit={handleAdd} className="mb-4 space-y-3 rounded-2xl bg-surface-2 p-3.5 ring-1 ring-line">
          <label className="block">
            <span className="text-xs font-medium text-muted">항목 이름</span>
            <input
              type="text"
              value={title}
              maxLength={60}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예: 월세, 넷플릭스, 휴대폰 요금"
              className="mt-1 block h-10 w-full rounded-xl bg-surface px-3 text-sm text-ink ring-1 ring-line outline-none placeholder:text-muted focus:ring-2 focus:ring-primary"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs font-medium text-muted">매달 금액</span>
              <div className="mt-1 flex items-center gap-1 rounded-xl bg-surface px-3 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
                <input
                  type="text"
                  inputMode="numeric"
                  value={amountText ? Number(amountText).toLocaleString("ko-KR") : ""}
                  onChange={(e) => setAmountText(e.target.value.replace(/\D/g, ""))}
                  placeholder="55,000"
                  className="h-10 min-w-0 flex-1 bg-transparent text-right text-sm font-semibold tabular-nums text-ink outline-none placeholder:text-muted"
                />
                <span className="text-xs text-muted">원</span>
              </div>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-muted">매달 결제일</span>
              <div className="mt-1 flex items-center gap-1 rounded-xl bg-surface px-3 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
                <span className="text-xs text-muted">매월</span>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={billingDay}
                  onChange={(e) => setBillingDay(e.target.value)}
                  className="h-10 min-w-0 flex-1 bg-transparent text-right text-sm font-semibold tabular-nums text-ink outline-none"
                />
                <span className="text-xs text-muted">일</span>
              </div>
            </label>
          </div>
          <label className="block">
            <span className="text-xs font-medium text-muted">카테고리</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
              className="mt-1 block h-10 w-full rounded-xl bg-surface px-3 text-sm text-ink ring-1 ring-line outline-none focus:ring-2 focus:ring-primary"
            >
              {[...FIXED_CATEGORIES, ...CATEGORIES.filter((c) => !FIXED_CATEGORIES.includes(c))].map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABEL[cat]}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="!h-9 !px-3 !text-xs" onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button type="submit" disabled={!canAdd} className="!h-9 !px-4 !text-xs">
              저장
            </Button>
          </div>
        </form>
      )}

      {fixedExpenses.length === 0 ? (
        <div className="flex items-start gap-3 text-sm text-ink-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink-2">
            <IconRepeat size={18} aria-hidden />
          </span>
          <p className="text-xs leading-5 text-muted">
            매달 같은 날 나가는 월세·통신비·구독을 등록하면, 평균 추정 대신 실제 결제일에 맞춰 월말 잔액을 계산해요.
          </p>
        </div>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {fixedExpenses.map((item) => (
              <li key={item.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <CategoryIcon category={item.category} size={32} />
                <div className={`min-w-0 flex-1 ${item.active ? "" : "opacity-50"}`}>
                  <p className="truncate text-sm font-medium text-ink">{item.title}</p>
                  <p className="text-xs text-muted">
                    매달 {item.billingDay}일 · {CATEGORY_LABEL[item.category]}
                  </p>
                </div>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${item.active ? "text-ink" : "text-muted line-through"}`}>
                  {formatWon(item.amount)}
                </span>
                <input
                  type="checkbox"
                  checked={item.active}
                  onChange={(e) => updateFixedExpense(item.id, { active: e.target.checked })}
                  aria-label={`${item.title} 예측에 반영`}
                  className="size-4 accent-primary"
                />
                <button
                  type="button"
                  onClick={() => removeFixedExpense(item.id)}
                  aria-label={`${item.title} 삭제`}
                  className="grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-critical"
                >
                  <IconTrash size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex items-center justify-between border-t border-line pt-3 text-xs text-ink-2">
            <span>예측 반영 중인 고정 지출</span>
            <b className="text-sm font-bold tabular-nums text-ink">{formatWon(activeTotal)} / 월</b>
          </p>
        </>
      )}
    </Card>
  );
}

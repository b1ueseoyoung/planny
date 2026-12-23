"use client";

import { useState } from "react";
import Link from "next/link";
import { IconChevronRight, IconClipboardText, IconPencil, IconPlus, IconSparkles, IconTrash } from "@tabler/icons-react";
import type { CalendarEvent, ISODate, Transaction } from "@planny/core/types";
import { useAppData } from "@/lib/store";
import { dDayLabel, formatDateKo, formatRangeKo } from "@planny/core/date";
import { formatCompact, formatWon } from "@planny/core/format";
import { eventCost, fixedExpensesInRange, routineDailyTotal } from "@planny/core/forecast";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { parseExpenseText, type ParsedExpenseItem } from "@planny/core/expense-paste";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button, LinkButton } from "@/components/ui/Button";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { ExpenseForm } from "./ExpenseForm";

/** 캘린더에서 고른 날의 일정과 지출 내역 */
export function DayDetail({ date }: { date: ISODate }) {
  const { data, today, fixedExpenses, dailyBaseline, addTransaction, importTransactions, updateTransaction, removeTransaction } =
    useAppData();
  const [addingExpense, setAddingExpense] = useState(false);
  const [pastingExpense, setPastingExpense] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);

  const events = data.events.filter((e) => e.startDate <= date && date <= e.endDate);
  const transactions = data.transactions.filter((t) => t.date === date);
  const dayTotal = transactions.reduce((sum, t) => sum + t.amount, 0);
  const isFuture = date > today;
  const routine = isFuture ? routineDailyTotal(data, today, fixedExpenses, dailyBaseline) : 0;
  const dueFixed = date >= today ? fixedExpensesInRange(fixedExpenses, date, date).map((item) => item.expense) : [];

  return (
    <Card>
      <CardTitle
        right={
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              className="!h-8 !px-2 !text-xs"
              aria-label="결제 문자 붙여넣기"
              onClick={() => {
                setEditingTxId(null);
                setAddingExpense(false);
                setPastingExpense((open) => !open);
              }}
            >
              <IconClipboardText size={14} aria-hidden />
              문자
            </Button>
            <Button
              variant="secondary"
              className="!h-8 !px-2.5 !text-xs"
              onClick={() => {
                setEditingTxId(null);
                setPastingExpense(false);
                setAddingExpense((open) => !open);
              }}
            >
              <IconPlus size={14} aria-hidden />
              지출
            </Button>
            <LinkButton href={`/events/new?date=${date}`} variant="secondary" className="!h-8 !px-2.5 !text-xs">
              <IconPlus size={14} aria-hidden />
              일정
            </LinkButton>
          </div>
        }
      >
        {formatDateKo(date)}
        <span className="ml-1.5 text-sm font-medium text-muted">{dDayLabel(date, today)}</span>
      </CardTitle>

      {pastingExpense && (
        <div className="mb-4">
          <ExpensePastePanel
            defaultDate={date}
            events={data.events}
            onImport={(items) => {
              importTransactions(
                items.map((item) => ({
                  date: item.date,
                  merchant: item.merchant,
                  amount: item.amount,
                  category: item.category,
                  ...(item.eventId ? { eventId: item.eventId } : {}),
                })),
              );
              setPastingExpense(false);
            }}
            onCancel={() => setPastingExpense(false)}
          />
        </div>
      )}

      {addingExpense && (
        <div className="mb-4">
          <ExpenseForm
            key={`new-${date}`}
            defaultDate={date}
            events={events}
            onSubmit={(values) => {
              addTransaction(values);
              setAddingExpense(false);
            }}
            onCancel={() => setAddingExpense(false)}
          />
        </div>
      )}

      {events.length > 0 && (
        <ul className="space-y-2">
          {events.map((e) => (
            <EventRow key={e.id} event={e} />
          ))}
        </ul>
      )}

      {dueFixed.length > 0 && (
        <ul className={`space-y-2 ${events.length > 0 ? "mt-3" : ""}`}>
          {dueFixed.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-surface-2 px-3 py-2.5">
              <CategoryIcon category={f.category} size={28} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{f.title}</p>
                <p className="text-xs text-muted">고정 지출 예정 · {CATEGORY_LABEL[f.category]}</p>
              </div>
              <span className="shrink-0 text-sm font-semibold tabular-nums">{formatWon(f.amount)}</span>
            </li>
          ))}
        </ul>
      )}

      {routine > 0 && (
        <div className={`flex items-center justify-between gap-3 ${events.length > 0 || dueFixed.length > 0 ? "mt-3" : ""}`}>
          <div>
            <p className="text-sm font-medium">평소 생활비</p>
            <p className="text-xs text-muted">최근 60일 하루 평균</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-muted">예상</p>
            <p className="text-sm font-semibold tabular-nums">{formatWon(Math.round(routine))}</p>
          </div>
        </div>
      )}

      {transactions.length > 0 && (
        <div className={events.length > 0 || routine > 0 ? "mt-4" : ""}>
          <p className="mb-2 text-xs font-medium text-muted">쓴 돈 · {formatWon(dayTotal)}</p>
          <ul className="space-y-2.5">
            {transactions.map((t) =>
              editingTxId === t.id ? (
                <li key={t.id}>
                  <ExpenseForm
                    defaultDate={t.date}
                    initial={t}
                    events={events}
                    submitLabel="수정 저장"
                    onSubmit={(values) => {
                      updateTransaction(t.id, values);
                      setEditingTxId(null);
                    }}
                    onCancel={() => setEditingTxId(null)}
                  />
                </li>
              ) : (
                <TransactionRow
                  key={t.id}
                  tx={t}
                  linkedEventTitle={data.events.find((e) => e.id === t.eventId)?.title}
                  onEdit={() => {
                    setAddingExpense(false);
                    setEditingTxId(t.id);
                  }}
                  onDelete={() => window.confirm("이 지출 기록을 삭제할까요?") && removeTransaction(t.id)}
                />
              ),
            )}
          </ul>
        </div>
      )}

      {events.length === 0 && transactions.length === 0 && routine === 0 && !addingExpense && (
        <p className="py-4 text-center text-sm text-muted">
          {isFuture ? "일정을 추가하면 예상 지출을 알려드려요" : "기록된 지출이 없어요"}
        </p>
      )}
    </Card>
  );
}

function TransactionRow({
  tx,
  linkedEventTitle,
  onEdit,
  onDelete,
}: {
  tx: Transaction;
  linkedEventTitle?: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex items-center gap-3">
      <CategoryIcon category={tx.category} size={32} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{tx.merchant}</p>
        <p className="truncate text-xs text-muted">
          {CATEGORY_LABEL[tx.category]}
          {linkedEventTitle ? ` · ${linkedEventTitle}` : ""}
        </p>
      </div>
      <span className="shrink-0 text-sm font-medium tabular-nums">{formatWon(tx.amount)}</span>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onEdit}
          aria-label={`${tx.merchant} 지출 수정`}
          className="grid size-7 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
        >
          <IconPencil size={14} aria-hidden />
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`${tx.merchant} 지출 삭제`}
          className="grid size-7 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-critical"
        >
          <IconTrash size={14} aria-hidden />
        </button>
      </div>
    </li>
  );
}

function EventRow({ event }: { event: CalendarEvent }) {
  const { data, today, removeEvent } = useAppData();
  const cost = eventCost(data, event);

  return (
    <li className="rounded-2xl bg-surface-2 p-3">
      <Link href={`/events/${event.id}`} className="group block">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-muted">
              {EVENT_TYPE_LABEL[event.eventType]}
              {event.location ? ` · ${event.location}` : ""}
            </p>
            <p className="flex items-center gap-1 truncate font-semibold group-hover:text-primary">
              <span className="truncate">{event.title}</span>
              <IconChevronRight size={15} className="shrink-0 text-muted" aria-hidden />
            </p>
            {event.startDate !== event.endDate && (
              <p className="text-xs text-muted">{formatRangeKo(event.startDate, event.endDate)}</p>
            )}
          </div>
          {cost.kind !== "none" && (
            <div className="shrink-0 text-right">
              <p className="text-xs text-muted">{cost.kind === "actual" ? "실제" : "예상"}</p>
              <p className="font-semibold tabular-nums">{formatWon(cost.amount)}</p>
            </div>
          )}
        </div>
      </Link>

      {cost.kind === "predicted" && event.prediction && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {event.prediction.items.map((item, i) => (
            <span key={i} className="rounded-full bg-surface px-2 py-0.5 text-xs text-ink-2">
              {item.label} {formatCompact(item.amount)}
            </span>
          ))}
        </div>
      )}

      <div className="mt-2 flex items-center gap-3">
        <Link href={`/events/${event.id}`} className="text-xs font-medium text-primary underline underline-offset-2">
          상세 · 수정
        </Link>
        {event.endDate >= today && (
          <button
            type="button"
            onClick={() => window.confirm("이 일정을 삭제할까요?") && removeEvent(event.id)}
            className="text-xs text-muted underline underline-offset-2"
          >
            삭제
          </button>
        )}
      </div>
    </li>
  );
}

function ExpensePastePanel({
  defaultDate,
  events,
  onImport,
  onCancel,
}: {
  defaultDate: ISODate;
  events: CalendarEvent[];
  onImport: (items: ParsedExpenseItem[]) => void;
  onCancel: () => void;
}) {
  const { auth } = useAppData();
  const [text, setText] = useState("");
  const [items, setItems] = useState<ParsedExpenseItem[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const canCallServerAi = auth.authenticated || (!auth.loading && !auth.serverConfigured);

  async function extract() {
    const trimmed = text.trim();
    if (!trimmed || loading) return;
    setStatus(null);

    // 1) 기기 안에서 규칙 파서를 먼저 실행해 불필요한 서버·AI 호출을 막는다
    const local = parseExpenseText(trimmed, defaultDate, events);
    if (local.items.length > 0 || !canCallServerAi) {
      setItems(local.items);
      if (local.items.length === 0) {
        setStatus(
          local.skippedCancelled > 0
            ? `취소·환불 내역 ${local.skippedCancelled}건만 있어 건너뛰었어요`
            : "금액과 사용처를 찾지 못했어요. 예: '신한카드 승인 15,800원 스타벅스'",
        );
      } else if (local.skippedCancelled > 0) {
        setStatus(`${local.items.length}건을 찾았어요 (취소 내역 ${local.skippedCancelled}건 제외)`);
      }
      return;
    }

    // 2) 로그인 상태에서 규칙으로 못 찾은 문자만 AI 보조 추출을 시도한다
    setLoading(true);
    try {
      const res = await fetch("/api/parse-expense", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          defaultDate,
          events: events.map((e) => ({
            id: e.id,
            title: e.title,
            startDate: e.startDate,
            endDate: e.endDate,
            location: e.location,
          })),
        }),
      });
      if (!res.ok) throw new Error("parse failed");
      const json = (await res.json()) as { items: ParsedExpenseItem[]; skippedCancelled: number };
      setItems(json.items);
      if (json.items.length === 0) {
        setStatus(
          json.skippedCancelled > 0
            ? `취소·환불 내역 ${json.skippedCancelled}건만 있어 건너뛰었어요`
            : "금액과 사용처를 찾지 못했어요. 예: '신한카드 승인 15,800원 스타벅스'",
        );
      } else if (json.skippedCancelled > 0) {
        setStatus(`${json.items.length}건을 찾았어요 (취소 내역 ${json.skippedCancelled}건 제외)`);
      }
    } catch {
      setItems(local.items);
      setStatus("금액과 사용처를 찾지 못했어요. 날짜·금액·사용처가 포함되게 붙여넣어 주세요");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl bg-surface-2 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
          <IconSparkles size={14} className="text-ai" aria-hidden />
          카드 승인 문자·영수증 붙여넣기
        </p>
        <button type="button" onClick={onCancel} className="text-xs text-muted hover:text-ink">
          닫기
        </button>
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder={"예:\n[Web발신] 신한카드 승인 07/18 14:20\n15,800원 일시불\n스타벅스 성수점"}
        className="w-full resize-none rounded-xl bg-surface p-2.5 text-xs leading-5 text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" className="!h-8 !px-3 !text-xs" onClick={extract} disabled={!text.trim() || loading}>
          {loading ? "분석 중…" : "자동 추출"}
        </Button>
      </div>

      {status && <p className="text-xs text-muted">{status}</p>}

      {items.length > 0 && (
        <div className="space-y-2 border-t border-line pt-2.5">
          <ul className="space-y-1.5">
            {items.map((item, idx) => (
              <li key={`${item.date}-${item.merchant}-${idx}`} className="flex items-center justify-between gap-2 rounded-xl bg-surface px-2.5 py-2 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">{item.merchant}</p>
                  <p className="truncate text-[11px] text-muted">
                    {item.date} · {CATEGORY_LABEL[item.category]}
                    {item.eventTitle ? ` · 일정 연결: ${item.eventTitle}` : ""}
                  </p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums">{formatWon(item.amount)}</span>
                <button
                  type="button"
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="항목 제외"
                  className="text-muted hover:text-critical"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <Button type="button" full className="!h-9 !text-xs" onClick={() => onImport(items)}>
            {items.length}건 지출에 바로 추가
          </Button>
        </div>
      )}
    </div>
  );
}

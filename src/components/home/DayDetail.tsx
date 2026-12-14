"use client";

import { useState } from "react";
import Link from "next/link";
import { IconChevronRight, IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import type { CalendarEvent, ISODate, Transaction } from "@/lib/types";
import { useAppData } from "@/lib/store";
import { dDayLabel, formatDateKo, formatRangeKo } from "@/lib/date";
import { formatCompact, formatWon } from "@/lib/format";
import { eventCost, fixedExpensesInRange, routineDailyTotal } from "@/lib/forecast";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@/lib/categories";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button, LinkButton } from "@/components/ui/Button";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { ExpenseForm } from "./ExpenseForm";

/** 캘린더에서 고른 날의 일정과 지출 내역 */
export function DayDetail({ date }: { date: ISODate }) {
  const { data, today, fixedExpenses, addTransaction, updateTransaction, removeTransaction } = useAppData();
  const [addingExpense, setAddingExpense] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);

  const events = data.events.filter((e) => e.startDate <= date && date <= e.endDate);
  const transactions = data.transactions.filter((t) => t.date === date);
  const dayTotal = transactions.reduce((sum, t) => sum + t.amount, 0);
  const isFuture = date > today;
  const routine = isFuture ? routineDailyTotal(data, today, fixedExpenses) : 0;
  const dueFixed = date >= today ? fixedExpensesInRange(fixedExpenses, date, date).map((item) => item.expense) : [];

  return (
    <Card>
      <CardTitle
        right={
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              className="!h-8 !px-2.5 !text-xs"
              onClick={() => {
                setEditingTxId(null);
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

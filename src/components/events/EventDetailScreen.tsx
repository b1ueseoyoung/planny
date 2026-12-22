"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  IconAlertTriangle,
  IconCheck,
  IconLink,
  IconLinkOff,
  IconMapPin,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconUsers,
} from "@tabler/icons-react";
import {
  CATEGORIES,
  EVENT_TYPES,
  type CalendarEvent,
  type Category,
  type EventType,
  type PredictedItem,
} from "@planny/core/types";
import { useAppData } from "@/lib/store";
import { addDays, formatDateKo, formatRangeKo, isSupportedDate, MAX_DATE, MIN_DATE } from "@planny/core/date";
import { formatCompact, formatSignedWon, formatWon } from "@planny/core/format";
import { predictionTotal } from "@planny/core/forecast";
import { tangibleLabel } from "@planny/core/home-summary";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button, LinkButton } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { ExpenseForm } from "@/components/home/ExpenseForm";
import { EventSplitCard } from "./EventSplitCard";

const MAX_AMOUNT = 100_000_000;

export function EventDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const { findEvent } = useAppData();
  const event = findEvent(id);

  if (!event) {
    return (
      <div>
        <PageHeader title="일정 상세" backHref="/" />
        <div className="px-5">
          <Card className="text-center">
            <p className="text-sm font-semibold text-ink">찾으시는 일정이 없어요</p>
            <p className="mt-1 text-xs text-muted">삭제되었거나 주소가 잘못되었을 수 있어요.</p>
            <LinkButton href="/" variant="secondary" className="mt-4">
              홈으로 돌아가기
            </LinkButton>
          </Card>
        </div>
      </div>
    );
  }

  // 저장이 끝나 event.id가 바뀌어도 입력 중인 내용이 지워지지 않게 주소의 id를 key로 쓴다
  return <EventDetailEditor key={id} event={event} />;
}

function EventDetailEditor({ event }: { event: CalendarEvent }) {
  const router = useRouter();
  const { data, updateEvent, removeEvent, addTransaction, updateTransaction, removeTransaction } = useAppData();

  const [title, setTitle] = useState(event.title);
  const [startDate, setStartDate] = useState(event.startDate);
  const [endDate, setEndDate] = useState(event.endDate);
  const [eventType, setEventType] = useState<EventType>(event.eventType);
  const [location, setLocation] = useState(event.location ?? "");
  const [items, setItems] = useState<PredictedItem[]>(() =>
    event.prediction ? event.prediction.items.map((item) => ({ ...item })) : [],
  );
  const [savedNotice, setSavedNotice] = useState(false);
  const [addingExpense, setAddingExpense] = useState(false);

  const dateValid = isSupportedDate(startDate) && isSupportedDate(endDate) && endDate >= startDate;
  const canSave = title.trim().length > 0 && dateValid;

  const linkedTxs = data.transactions
    .filter((t) => t.eventId === event.id)
    .sort((a, b) => a.date.localeCompare(b.date));
  const actualTotal = linkedTxs.reduce((sum, t) => sum + t.amount, 0);
  const predictedSum = items.reduce((sum, item) => sum + item.amount, 0);
  const hasPrediction = event.prediction !== null || items.length > 0;

  // 일정 전후 2일 안의 연결되지 않은 거래를 후보로 보여준다
  const windowFrom = addDays(event.startDate, -2);
  const windowTo = addDays(event.endDate, 2);
  const candidateTxs = data.transactions
    .filter((t) => !t.eventId && t.date >= windowFrom && t.date <= windowTo)
    .sort((a, b) => a.date.localeCompare(b.date));

  function updateItem(index: number, patch: Partial<PredictedItem>) {
    setSavedNotice(false);
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function addItem() {
    setSavedNotice(false);
    setItems((prev) => [...prev, { category: "meal", label: "새 항목", amount: 0 }]);
  }

  function removeItem(index: number) {
    setSavedNotice(false);
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    const cleanTitle = title.trim().slice(0, 200);
    const cleanLocation = location.trim() ? location.trim().slice(0, 100) : null;
    const cleanItems = items
      .filter((item) => item.label.trim().length > 0)
      .map((item) => ({
        category: item.category,
        label: item.label.trim().slice(0, 60),
        amount: Math.max(0, Math.min(item.amount, MAX_AMOUNT)),
      }));

    const nextPrediction =
      event.prediction || cleanItems.length > 0
        ? {
            title: cleanTitle,
            startDate,
            endDate,
            eventType,
            location: cleanLocation,
            people: event.people ?? [],
            items: cleanItems,
            reasons: event.prediction?.reasons ?? [],
            savingTips: event.prediction?.savingTips ?? [],
          }
        : null;

    updateEvent(event.id, {
      title: cleanTitle,
      startDate,
      endDate,
      eventType,
      location: cleanLocation,
      prediction: nextPrediction,
    });
    setSavedNotice(true);
  }

  function handleDelete() {
    if (!window.confirm("이 일정을 삭제할까요?\n연결된 지출 기록은 지워지지 않고 일반 지출로 남아요.")) return;
    removeEvent(event.id);
    router.push(`/?date=${event.startDate}`);
  }

  const diff = actualTotal - predictedSum;

  return (
    <div>
      <PageHeader
        title="일정 상세"
        subtitle={formatRangeKo(event.startDate, event.endDate)}
        backHref={`/?date=${event.startDate}`}
      />

      <div className="space-y-4 px-5">
        {/* 예상 vs 실제 요약 카드 */}
        {hasPrediction && actualTotal > 0 && (
          <Card>
            <CardTitle>예상 vs 실제 지출</CardTitle>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-surface-2 p-3">
                <p className="text-xs text-muted">예상 비용</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-ink-2">{formatWon(predictedSum)}</p>
              </div>
              <div className="rounded-2xl bg-surface-2 p-3">
                <p className="text-xs text-muted">실제 쓴 돈</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-ink">{formatWon(actualTotal)}</p>
              </div>
            </div>
            <p className="mt-3 text-sm text-ink-2">
              {diff === 0 ? (
                "예상 금액과 딱 맞게 썼어요."
              ) : diff > 0 ? (
                <>
                  예상보다 <b className="text-critical">{formatWon(diff)}</b> 더 썼어요 ({formatSignedWon(-diff)} 차이)
                </>
              ) : (
                <>
                  예상보다 <b className="text-good">{formatWon(-diff)}</b> 덜 썼어요!{" "}
                  <b className="text-flame-text">{tangibleLabel(-diff)}</b> 값을 아꼈어요.
                </>
              )}
            </p>
          </Card>
        )}

        {/* 일정 기본 정보 + 예상 항목 수정 */}
        <Card>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">일정 정보 · 예상 비용</h2>
              {event.source && (
                <span className="inline-flex items-center gap-1 rounded-full bg-ai/15 px-2.5 py-0.5 text-xs font-semibold text-ai">
                  <IconSparkles size={12} aria-hidden />
                  {event.source === "ai" ? "AI 예측" : "목업 예측"}
                </span>
              )}
            </div>

            <label className="block">
              <span className="text-xs font-medium text-muted">일정 이름</span>
              <input
                type="text"
                value={title}
                maxLength={200}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setSavedNotice(false);
                }}
                className="mt-1 block h-11 w-full rounded-xl bg-surface-2 px-3 text-sm font-medium text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs font-medium text-muted">시작일</span>
                <input
                  type="date"
                  value={startDate}
                  min={MIN_DATE}
                  max={MAX_DATE}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setStartDate(e.target.value);
                    if (endDate < e.target.value) setEndDate(e.target.value);
                    setSavedNotice(false);
                  }}
                  className="mt-1 block h-10 w-full rounded-xl bg-surface-2 px-2.5 text-sm text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-muted">종료일</span>
                <input
                  type="date"
                  value={endDate}
                  min={isSupportedDate(startDate) ? startDate : MIN_DATE}
                  max={MAX_DATE}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    setEndDate(e.target.value);
                    setSavedNotice(false);
                  }}
                  className="mt-1 block h-10 w-full rounded-xl bg-surface-2 px-2.5 text-sm text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary"
                />
              </label>
            </div>
            {!dateValid && (
              <p role="alert" className="inline-flex items-center gap-1 text-xs font-medium text-critical">
                <IconAlertTriangle size={14} aria-hidden />
                종료일이 시작일과 같거나 뒤여야 해요
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs font-medium text-muted">일정 종류</span>
                <select
                  value={eventType}
                  onChange={(e) => {
                    setEventType(e.target.value as EventType);
                    setSavedNotice(false);
                  }}
                  className="mt-1 block h-10 w-full rounded-xl bg-surface-2 px-2.5 text-sm text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary"
                >
                  {EVENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {EVENT_TYPE_LABEL[type]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-muted">
                  <IconMapPin size={12} aria-hidden />
                  장소
                </span>
                <input
                  type="text"
                  value={location}
                  maxLength={100}
                  placeholder="예: 성수동"
                  onChange={(e) => {
                    setLocation(e.target.value);
                    setSavedNotice(false);
                  }}
                  className="mt-1 block h-10 w-full rounded-xl bg-surface-2 px-2.5 text-sm text-ink outline-none ring-1 ring-line placeholder:text-muted focus:ring-2 focus:ring-primary"
                />
              </label>
            </div>

            {event.people && event.people.length > 0 && (
              <p className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-xs text-ink-2">
                <IconUsers size={13} aria-hidden />
                함께하는 사람: {event.people.join(", ")}
              </p>
            )}

            {/* 예상 항목 리스트 */}
            <div className="border-t border-line pt-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-muted">예상 지출 항목</span>
                <button
                  type="button"
                  onClick={addItem}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
                >
                  <IconPlus size={13} aria-hidden />
                  항목 추가
                </button>
              </div>
              {items.length === 0 ? (
                <p className="py-2 text-xs text-muted">예상 항목이 없어요. 항목을 추가해서 예산을 잡아둘 수 있어요.</p>
              ) : (
                <ul className="space-y-2.5">
                  {items.map((item, i) => (
                    <li key={i} className="space-y-1.5 rounded-2xl bg-surface-2 p-2.5">
                      <div className="flex items-center gap-2">
                        <CategoryIcon category={item.category} size={28} />
                        <input
                          type="text"
                          value={item.label}
                          maxLength={60}
                          aria-label={`항목 ${i + 1} 이름`}
                          onChange={(e) => updateItem(i, { label: e.target.value })}
                          className="h-8 min-w-0 flex-1 rounded-lg bg-surface px-2 text-sm text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary"
                        />
                        <button
                          type="button"
                          onClick={() => removeItem(i)}
                          aria-label={`${item.label} 항목 삭제`}
                          className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:text-critical"
                        >
                          <IconTrash size={14} aria-hidden />
                        </button>
                      </div>
                      <div className="flex items-center gap-2 pl-9">
                        <select
                          value={item.category}
                          aria-label={`${item.label} 카테고리`}
                          onChange={(e) => updateItem(i, { category: e.target.value as Category })}
                          className="h-8 rounded-lg bg-surface px-2 text-xs text-ink-2 outline-none ring-1 ring-line"
                        >
                          {CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {CATEGORY_LABEL[cat]}
                            </option>
                          ))}
                        </select>
                        <label className="ml-auto flex items-center gap-1 rounded-lg bg-surface px-2 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
                          <span className="sr-only">{item.label} 금액</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={item.amount.toLocaleString("ko-KR")}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/\D/g, "");
                              updateItem(i, { amount: digits ? Math.min(Number(digits), MAX_AMOUNT) : 0 });
                            }}
                            onFocus={(e) => e.target.select()}
                            className="h-8 w-24 bg-transparent text-right text-sm font-semibold tabular-nums text-ink outline-none"
                          />
                          <span className="text-xs text-muted">원</span>
                        </label>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-3 flex items-center justify-between pt-2">
                <span className="text-sm font-semibold">총 예상 비용</span>
                <span className="text-lg font-bold tabular-nums">{formatWon(predictedSum)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {savedNotice ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-good" aria-live="polite">
                  <IconCheck size={14} aria-hidden />
                  변경 내용을 저장했어요
                </span>
              ) : (
                <span className="text-xs text-muted">
                  {event.prediction && predictionTotal(event.prediction) !== predictedSum
                    ? "저장하면 홈 예산 예측에 바로 반영돼요"
                    : ""}
                </span>
              )}
              <Button type="submit" disabled={!canSave}>
                변경 저장
              </Button>
            </div>
          </form>
        </Card>

        {/* 예측 근거 & 절약 팁 */}
        {event.prediction && (event.prediction.reasons.length > 0 || event.prediction.savingTips.length > 0) && (
          <Card>
            <CardTitle>예측 근거 · 아끼는 방법</CardTitle>
            {event.prediction.reasons.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold text-muted">이렇게 예측했어요</p>
                <ul className="list-disc space-y-1 pl-4 text-sm text-ink-2">
                  {event.prediction.reasons.map((reason, i) => (
                    <li key={i}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}
            {event.prediction.savingTips.length > 0 && (
              <div className={event.prediction.reasons.length > 0 ? "mt-4" : ""}>
                <p className="mb-1.5 text-xs font-semibold text-muted">아낄 수 있는 방법</p>
                <ul className="space-y-1.5 text-sm">
                  {event.prediction.savingTips.map((tip, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <span className="text-ink-2">
                        {tip.label} <span className="text-xs font-semibold text-flame-text">{tangibleLabel(tip.amount)} 값</span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">-{formatWon(tip.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        )}

        {/* 실제 지출 연결 / 직접 기록 */}
        <Card>
          <CardTitle
            right={
              <Button
                variant="secondary"
                className="!h-8 !px-2.5 !text-xs"
                onClick={() => setAddingExpense((open) => !open)}
              >
                <IconPlus size={14} aria-hidden />
                실제 지출 추가
              </Button>
            }
          >
            연결된 실제 지출
          </CardTitle>

          {addingExpense && (
            <div className="mb-4">
              <ExpenseForm
                defaultDate={event.startDate}
                lockedEventId={event.id}
                submitLabel="이 일정에 지출 기록"
                onSubmit={(values) => {
                  addTransaction(values);
                  setAddingExpense(false);
                }}
                onCancel={() => setAddingExpense(false)}
              />
            </div>
          )}

          {linkedTxs.length === 0 ? (
            <p className="text-sm text-muted">
              아직 연결된 실제 지출이 없어요. 일정이 끝난 뒤 실제 지출을 기록하거나 아래에서 연결하면 예상과 비교할 수 있어요.
            </p>
          ) : (
            <>
              <ul className="space-y-2.5">
                {linkedTxs.map((t) => (
                  <li key={t.id} className="flex items-center gap-3">
                    <CategoryIcon category={t.category} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.merchant}</p>
                      <p className="text-xs text-muted">
                        {formatDateKo(t.date, false)} · {CATEGORY_LABEL[t.category]}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{formatWon(t.amount)}</span>
                    <button
                      type="button"
                      onClick={() => updateTransaction(t.id, { eventId: undefined })}
                      aria-label={`${t.merchant} 일정 연결 해제`}
                      title="일정 연결 해제"
                      className="grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
                    >
                      <IconLinkOff size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => window.confirm("이 지출을 삭제할까요?") && removeTransaction(t.id)}
                      aria-label={`${t.merchant} 지출 삭제`}
                      className="grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-critical"
                    >
                      <IconTrash size={14} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                <span className="text-sm font-semibold">실제 지출 합계</span>
                <span className="text-lg font-bold tabular-nums">{formatWon(actualTotal)}</span>
              </div>
            </>
          )}

          {candidateTxs.length > 0 && (
            <div className="mt-4 border-t border-line pt-4">
              <p className="mb-2 text-xs font-semibold text-muted">
                이 일정 전후의 미연결 지출 ({candidateTxs.length}건)
              </p>
              <ul className="space-y-2">
                {candidateTxs.map((t) => (
                  <li key={t.id} className="flex items-center gap-2.5 rounded-2xl bg-surface-2 px-3 py-2">
                    <CategoryIcon category={t.category} size={28} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.merchant}</p>
                      <p className="text-xs text-muted">
                        {formatDateKo(t.date, false)} · {formatCompact(t.amount)}원
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      className="!h-8 !bg-surface !px-2.5 !text-xs"
                      onClick={() => updateTransaction(t.id, { eventId: event.id })}
                    >
                      <IconLink size={13} aria-hidden />
                      연결
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <EventSplitCard
          title={title.trim() || event.title}
          actualTotal={actualTotal}
          predictedTotal={predictedSum}
          people={event.people}
        />

        <Button variant="secondary" full onClick={handleDelete} className="!text-critical">
          <IconTrash size={16} aria-hidden />
          이 일정 삭제하기
        </Button>
      </div>
    </div>
  );
}

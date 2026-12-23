"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  IconArrowRight,
  IconCalendarPlus,
  IconCheck,
  IconRefresh,
  IconSend2,
  IconSparkles,
} from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import {
  answerQuestion,
  buildCreateEventAnswer,
  buildStarterQuestions,
  extractCreateEventText,
} from "@planny/core/assistant/engine";
import { MAX_QUESTION_LENGTH } from "@/lib/assistant/request";
import type { ChatLink, ChatResponse, ChatTurn, SuggestedEventAction } from "@planny/core/assistant/types";
import { formatRangeKo } from "@planny/core/date";
import { formatCompact, formatWon } from "@planny/core/format";
import { buildHistorySummary } from "@planny/core/history";
import { estimateCosts } from "@planny/core/predict/estimate";
import { understandByRules } from "@planny/core/predict/rules";
import type { AiCreditSummary } from "@/lib/api/ai-credits";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface MessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  source?: "ai" | "rules";
  notice?: string | null;
  links?: ChatLink[];
  followUps?: string[];
  suggestedEvent?: SuggestedEventAction;
  savedEventId?: string;
}

export function ChatScreen() {
  const { data, today, fixedExpenses, monthlyBudgets, savedGoals, excludedCategories, dailyBaseline, auth, addEvent } =
    useAppData();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [credits, setCredits] = useState<AiCreditSummary | null>(null);
  const nextIdRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);

  const canCallServerAi = auth.authenticated || (!auth.loading && !auth.serverConfigured);

  useEffect(() => {
    if (!auth.authenticated) return;
    let active = true;
    fetch("/api/ai/credits", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<AiCreditSummary>) : null))
      .then((summary) => {
        if (active && summary) setCredits(summary);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [auth.authenticated]);

  const starters = useMemo(
    () => [...buildStarterQuestions(data, today).slice(0, 3), "이번 주 토요일 성수동 친구 모임 일정 추가해 줘"],
    [data, today],
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, loading]);

  function appendLocalRuleReply(question: string, notice: string) {
    const ctx = {
      data,
      today,
      fixedExpenses,
      monthlyBudgets,
      savedGoals,
      excludedCategories,
      dailyBaseline,
    };
    const eventText = extractCreateEventText(question);
    if (eventText) {
      const hist = buildHistorySummary(data, today, dailyBaseline);
      const prediction = estimateCosts(
        understandByRules({ text: eventText, defaultDate: today, today, history: hist }),
        hist,
        "rules",
      );
      const built = buildCreateEventAnswer(prediction, "mock", ctx);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${++nextIdRef.current}`,
          role: "assistant",
          text: built.reply,
          source: "rules",
          notice,
          links: built.links,
          followUps: built.followUps,
          suggestedEvent: built.suggestedEvent,
        },
      ]);
      return;
    }

    const fallback = answerQuestion(question, ctx);
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${++nextIdRef.current}`,
        role: "assistant",
        text: fallback.reply,
        source: "rules",
        notice,
        links: fallback.links,
        followUps: fallback.followUps,
      },
    ]);
  }

  async function ask(raw: string) {
    const question = raw.trim();
    if (!question || loading) return;

    const userMsg: MessageItem = {
      id: `u-${++nextIdRef.current}`,
      role: "user",
      text: question,
    };
    const history: ChatTurn[] = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");

    // 비로그인 상태에서는 개인정보 처리방침에 맞춰 서버로 데이터를 보내지 않고 기기 안에서만 계산한다
    if (!canCallServerAi) {
      appendLocalRuleReply(
        question,
        "로그인하지 않은 상태라 서버 전송 없이 기기 안에서 규칙 분석으로 답했어요",
      );
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          today,
          history,
          data,
          fixedExpenses,
          monthlyBudgets,
          savedGoals,
          excludedCategories,
          dailyBaseline,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as ChatResponse & { credits?: AiCreditSummary };
      if (json.credits) setCredits(json.credits);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${++nextIdRef.current}`,
          role: "assistant",
          text: json.reply,
          source: json.source,
          notice: json.notice,
          links: json.links,
          followUps: json.followUps,
          suggestedEvent: json.suggestedEvent,
        },
      ]);
    } catch {
      appendLocalRuleReply(question, "오프라인 규칙 분석으로 계산했어요");
    } finally {
      setLoading(false);
    }
  }

  function saveSuggestedEvent(msgId: string, action: SuggestedEventAction) {
    const created = addEvent(action.prediction, action.source);
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, savedEventId: created.id } : m)),
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void ask(input);
  }

  const latestFollowUps = [...messages].reverse().find((m) => m.role === "assistant" && m.followUps?.length)?.followUps;
  const displayedCredits = auth.authenticated ? credits : null;

  return (
    <div className="flex min-h-[calc(100dvh-5rem)] flex-col px-5 pt-5">
      <header className="flex items-start justify-between gap-2 pb-4">
        <div>
          <p className="inline-flex items-center gap-1 text-xs font-bold text-ai">
            <IconSparkles size={14} aria-hidden />
            Planny AI 어시스턴트
          </p>
          <h1 className="mt-0.5 text-2xl font-bold">소비·일정 질문</h1>
          <p className="mt-1 text-xs text-muted">
            질문 답변뿐 아니라 &ldquo;토요일 모임 일정 추가해 줘&rdquo;처럼 바로 일정을 잡을 수도 있어요.
          </p>
          {displayedCredits && (
            <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-ai/10 px-2.5 py-0.5 text-[11px] font-semibold text-ai">
              <IconSparkles size={11} aria-hidden />
              이번 달 AI 크레딧 {displayedCredits.monthlyRemaining}/{displayedCredits.monthlyLimit}
              {displayedCredits.monthlyRemaining === 0 && (
                <span className="font-normal text-muted"> · {displayedCredits.resetDate} 초기화</span>
              )}
            </p>
          )}
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            aria-label="대화 초기화"
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-3 py-1.5 text-xs font-medium text-ink-2 ring-1 ring-line transition hover:bg-surface-2 hover:text-ink"
          >
            <IconRefresh size={14} aria-hidden />
            새 질문
          </button>
        )}
      </header>

      <div className="flex-1 space-y-3 pb-28" role="log" aria-live="polite" aria-label="AI 대화 내역">
        {displayedCredits && displayedCredits.monthlyRemaining === 0 && (
          <p className="rounded-2xl bg-surface px-3.5 py-2.5 text-xs leading-5 text-ink-2 ring-1 ring-line">
            이번 달 AI 크레딧을 모두 사용했어요. {displayedCredits.resetDate}에 다시 채워지며, 규칙 분석으로는 계속 무료로 질문할 수 있어요.
          </p>
        )}
        {messages.length === 0 ? (
          <Card className="space-y-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-ink">무엇이 궁금하세요?</p>
              <p className="text-xs leading-5 text-ink-2">
                함께한 사람 일정, 예산 여유, 카테고리 지출 조회부터 채팅으로 바로 일정 등록까지 도와드려요.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {starters.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void ask(q)}
                  className="rounded-2xl bg-surface-2 px-3.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-ai/15 hover:text-ai"
                >
                  {q}
                </button>
              ))}
            </div>
          </Card>
        ) : (
          messages.map((msg) =>
            msg.role === "user" ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-3xl rounded-tr-lg bg-primary-fill px-4 py-2.5 text-sm leading-6 text-on-primary">
                  {msg.text}
                </div>
              </div>
            ) : (
              <div key={msg.id} className="space-y-2">
                <div className="max-w-[92%] rounded-3xl rounded-tl-lg bg-surface p-4 ring-1 ring-line">
                  <div className="mb-1.5 flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-ai/15 px-2 py-0.5 text-[11px] font-bold text-ai">
                      <IconSparkles size={11} aria-hidden />
                      {msg.source === "ai" ? "AI 답변" : "규칙 분석"}
                    </span>
                  </div>
                  <p className="text-sm leading-6 text-ink">{msg.text}</p>

                  {msg.suggestedEvent && (
                    <div className="mt-3 space-y-2.5 rounded-2xl bg-surface-2 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink">{msg.suggestedEvent.prediction.title}</p>
                          <p className="text-xs text-muted">
                            {formatRangeKo(
                              msg.suggestedEvent.prediction.startDate,
                              msg.suggestedEvent.prediction.endDate,
                            )}
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-bold tabular-nums text-ink">
                          {formatWon(msg.suggestedEvent.estimatedTotal)}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {msg.suggestedEvent.prediction.items.map((item, idx) => (
                          <span key={idx} className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-2">
                            {item.label} {formatCompact(item.amount)}
                          </span>
                        ))}
                      </div>

                      <p className="text-[11px] text-ink-2">
                        {Number(msg.suggestedEvent.month.slice(5))}월 예상 잔액:{" "}
                        <span className="tabular-nums">{formatCompact(msg.suggestedEvent.projectedBalanceBefore)}원</span> →{" "}
                        <b
                          className={`tabular-nums ${
                            msg.suggestedEvent.projectedBalanceAfter < 0 ? "text-critical" : "text-good"
                          }`}
                        >
                          {formatCompact(msg.suggestedEvent.projectedBalanceAfter)}원
                        </b>
                      </p>

                      {msg.savedEventId ? (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-good/15 px-3 py-2 text-xs font-semibold text-good">
                          <span className="inline-flex items-center gap-1">
                            <IconCheck size={14} aria-hidden />
                            캘린더에 추가되었어요
                          </span>
                          <Link href={`/events/${msg.savedEventId}`} className="underline underline-offset-2">
                            일정 보기
                          </Link>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          full
                          className="!h-9 !text-xs"
                          onClick={() => saveSuggestedEvent(msg.id, msg.suggestedEvent!)}
                        >
                          <IconCalendarPlus size={15} aria-hidden />
                          캘린더에 바로 추가
                        </Button>
                      )}
                    </div>
                  )}

                  {msg.links && msg.links.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {msg.links.map((link) => (
                        <Link
                          key={`${link.href}-${link.label}`}
                          href={link.href}
                          className="inline-flex items-center gap-1 rounded-xl bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-ink-2 transition hover:bg-primary/15 hover:text-primary"
                        >
                          {link.label}
                          <IconArrowRight size={13} aria-hidden />
                        </Link>
                      ))}
                    </div>
                  )}

                  {msg.notice && <p className="mt-2.5 text-[11px] text-muted">{msg.notice}</p>}
                </div>
              </div>
            ),
          )
        )}

        {loading && (
          <div className="max-w-[75%] rounded-3xl rounded-tl-lg bg-surface px-4 py-3 text-xs text-muted ring-1 ring-line">
            기록을 집계하고 답변을 정리하고 있어요…
          </div>
        )}

        {!loading && latestFollowUps && latestFollowUps.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {latestFollowUps.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void ask(q)}
                className="rounded-full bg-surface px-3 py-1.5 text-xs font-medium text-ink-2 ring-1 ring-line transition hover:bg-surface-2 hover:text-ink"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* 하단 입력 바 (하단 탭 바로 위에 고정) */}
      <form
        onSubmit={handleSubmit}
        className="fixed inset-x-0 bottom-[66px] z-10 mx-auto w-full max-w-[440px] border-t border-line bg-page/95 px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur"
      >
        <div className="flex items-center gap-2 rounded-2xl bg-surface px-3 py-1.5 ring-1 ring-line focus-within:ring-2 focus-within:ring-primary">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={MAX_QUESTION_LENGTH}
            placeholder="질문하거나 '토요일 모임 추가해 줘'라고 입력"
            aria-label="소비나 일정에 대해 질문하기"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-sm text-ink placeholder:text-muted focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            aria-label="질문 보내기"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-fill text-on-primary transition hover:opacity-90 disabled:opacity-40"
          >
            <IconSend2 size={18} aria-hidden />
          </button>
        </div>
      </form>
    </div>
  );
}

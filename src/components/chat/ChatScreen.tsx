"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  IconArrowRight,
  IconRefresh,
  IconSend2,
  IconSparkles,
} from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { answerQuestion, buildStarterQuestions } from "@/lib/assistant/engine";
import { MAX_QUESTION_LENGTH } from "@/lib/assistant/request";
import type { ChatLink, ChatResponse, ChatTurn } from "@/lib/assistant/types";
import { Card } from "@/components/ui/Card";

interface MessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  source?: "ai" | "rules";
  notice?: string | null;
  links?: ChatLink[];
  followUps?: string[];
}

export function ChatScreen() {
  const { data, today, fixedExpenses, monthlyBudgets, savedGoals, excludedCategories } = useAppData();
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const nextIdRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);

  const starters = useMemo(() => buildStarterQuestions(data, today), [data, today]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, loading]);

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
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as ChatResponse;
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
        },
      ]);
    } catch {
      // 서버에 닿지 못해도 로컬 계산 엔진으로 정확한 답변을 즉시 돌려준다
      const fallback = answerQuestion(question, {
        data,
        today,
        fixedExpenses,
        monthlyBudgets,
        savedGoals,
        excludedCategories,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${++nextIdRef.current}`,
          role: "assistant",
          text: fallback.reply,
          source: "rules",
          notice: "오프라인 규칙 분석으로 계산했어요",
          links: fallback.links,
          followUps: fallback.followUps,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void ask(input);
  }

  const latestFollowUps = [...messages].reverse().find((m) => m.role === "assistant" && m.followUps?.length)?.followUps;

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
            모든 금액·날짜 계산은 코드로 정확히 집계하고, AI가 자연스럽게 설명해 드려요.
          </p>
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
        {messages.length === 0 ? (
          <Card className="space-y-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-ink">무엇이 궁금하세요?</p>
              <p className="text-xs leading-5 text-ink-2">
                함께한 사람 일정, 이번 달·다음 달 예산 여유, 카테고리별 지출, 절약 방법까지 바로 물어보세요.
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
            placeholder="예: 민지 언제 만났지? / 이번 달 예산 괜찮아?"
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

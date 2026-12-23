"use client";

import { useRef, useState } from "react";
import { IconCalendarDollar, IconCheck, IconSparkles, IconUpload, IconX } from "@tabler/icons-react";
import { parseCardCsv, type ParsedCsvTransaction } from "@planny/core/csv-import";
import {
  CAFE_DELIVERY_OPTIONS,
  DEFAULT_SPENDING_QUIZ_ANSWERS,
  LUNCH_OPTIONS,
  TRANSPORT_OPTIONS,
  buildDailyBaseline,
  dailyBaselineTotal,
  hasDailyBaseline,
  type DailyBaseline,
  type QuizOption,
  type SpendingQuizAnswers,
} from "@planny/core/daily-baseline";
import { formatWon } from "@planny/core/format";
import { useAppData } from "@/lib/store";
import { Button } from "@/components/ui/Button";

function pickClosest<V extends string>(
  options: readonly QuizOption<V>[],
  actual: number,
  fallback: V,
): V {
  if (actual <= 0) return fallback;
  let best = options[0];
  let bestDiff = Math.abs(dailyBaselineTotal(best.daily) - actual);
  for (const option of options.slice(1)) {
    const diff = Math.abs(dailyBaselineTotal(option.daily) - actual);
    if (diff < bestDiff) {
      best = option;
      bestDiff = diff;
    }
  }
  return best.value;
}

function initialQuizAnswers(baseline: DailyBaseline): SpendingQuizAnswers {
  if (!hasDailyBaseline(baseline)) return DEFAULT_SPENDING_QUIZ_ANSWERS;
  return {
    lunch: pickClosest(LUNCH_OPTIONS, baseline.meal ?? 0, DEFAULT_SPENDING_QUIZ_ANSWERS.lunch),
    cafeDelivery: pickClosest(
      CAFE_DELIVERY_OPTIONS,
      (baseline.cafe ?? 0) + (baseline.delivery ?? 0),
      DEFAULT_SPENDING_QUIZ_ANSWERS.cafeDelivery,
    ),
    transport: pickClosest(
      TRANSPORT_OPTIONS,
      baseline.transport ?? 0,
      DEFAULT_SPENDING_QUIZ_ANSWERS.transport,
    ),
  };
}

/** 첫 방문 시 샘플/내 예산 시작을 고르고, 재진입 시 기존 기록을 지키며 예산·하루 생활비 기준만 조정하는 온보딩 시트 */
export function OnboardingSheet() {
  const { data, dailyBaseline, auth, onboardingReopened, completeOnboarding, dismissOnboarding } = useAppData();
  const isAdjusting = onboardingReopened || auth.authenticated;

  const [step, setStep] = useState<"choice" | "fresh">(isAdjusting ? "fresh" : "choice");
  const [userName, setUserName] = useState(() => (isAdjusting && data.userName !== "나" ? data.userName : ""));
  const [budgetText, setBudgetText] = useState(() => String(isAdjusting ? data.budget : 1_200_000));
  const [quiz, setQuiz] = useState<SpendingQuizAnswers>(() => initialQuizAnswers(dailyBaseline));
  const [csvRows, setCsvRows] = useState<ParsedCsvTransaction[]>([]);
  const [csvStatus, setCsvStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const computedBaseline = buildDailyBaseline(quiz);
  const dailyTotal = dailyBaselineTotal(computedBaseline);

  async function handleCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    e.target.value = "";
    const parsed = parseCardCsv(raw);
    setCsvRows(parsed.rows);
    setCsvStatus(
      parsed.rows.length > 0
        ? `카드 내역 ${parsed.rows.length}건을 불러올 준비가 됐어요`
        : "CSV에서 유효한 지출 행을 찾지 못했어요 (예: 이용일자,가맹점명,이용금액)",
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const fallbackBudget = isAdjusting ? data.budget : 1_200_000;
    const budget = Math.max(0, Math.round(Number(budgetText.replace(/,/g, "")) || fallbackBudget));
    if (isAdjusting) {
      completeOnboarding({
        mode: "update",
        userName: userName.trim() || data.userName || "나",
        budget,
        dailyBaseline: computedBaseline,
      });
      return;
    }
    completeOnboarding({
      mode: "fresh",
      userName: userName.trim() || "나",
      budget,
      dailyBaseline: computedBaseline,
      transactions: csvRows.map((row) => ({
        date: row.date,
        merchant: row.merchant,
        amount: row.amount,
        category: row.category,
      })),
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-40 flex items-end justify-center bg-page/80 p-4 backdrop-blur-sm sm:items-center"
    >
      <div className="max-h-[90dvh] w-full max-w-[408px] overflow-y-auto rounded-3xl bg-surface p-6 shadow-xl shadow-shadow ring-1 ring-line">
        {step === "choice" ? (
          <div className="space-y-5">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-ai/15 px-2.5 py-1 text-xs font-bold text-ai">
                <IconSparkles size={13} aria-hidden />
                Planny 시작하기
              </span>
              <h2 id="onboarding-title" className="mt-3 text-xl font-bold leading-snug text-ink">
                일정을 넣으면 이번 달 예산에
                <br />
                미치는 영향을 먼저 알려드려요
              </h2>
              <p className="mt-2 text-xs leading-5 text-ink-2">
                미리 채워진 샘플로 기능을 둘러보거나, 내 한 달 예산과 평소 생활비 기준으로 바로 시작할 수 있어요.
              </p>
            </div>

            <div className="space-y-2.5">
              <Button type="button" size="lg" full onClick={() => setStep("fresh")}>
                <IconCalendarDollar size={18} aria-hidden />
                내 예산·생활비 기준으로 시작하기
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                full
                onClick={() => completeOnboarding({ mode: "sample" })}
              >
                샘플 데이터로 먼저 둘러보기
              </Button>
            </div>

            <p className="text-center text-[11px] text-muted">
              나중에 설정 &gt; 데이터에서 언제든 바꿀 수 있어요.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 id="onboarding-title" className="text-lg font-bold text-ink">
                {isAdjusting ? "예산·생활비 기준 바꾸기" : "내 소비 기준 정하기"}
              </h2>
              {isAdjusting ? (
                <button
                  type="button"
                  onClick={dismissOnboarding}
                  aria-label="닫기"
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-muted hover:bg-surface-2 hover:text-ink"
                >
                  <IconX size={14} aria-hidden />
                  닫기
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStep("choice")}
                  className="text-xs font-medium text-muted hover:text-ink"
                >
                  뒤로
                </button>
              )}
            </div>

            {isAdjusting && (
              <p className="rounded-2xl bg-surface-2 px-3.5 py-2.5 text-xs leading-5 text-ink-2">
                기존 소비 내역과 일정은 그대로 유지되고, 예산과 하루 생활비 기준만 업데이트돼요.
              </p>
            )}

            <label className="block">
              <span className="text-xs font-medium text-ink-2">이름 또는 닉네임 (선택)</span>
              <input
                type="text"
                value={userName}
                onChange={(e) => setUserName(e.target.value)}
                maxLength={20}
                placeholder="예: 서영"
                className="mt-1 h-11 w-full rounded-2xl bg-surface-2 px-3.5 text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-ink-2">한 달 생활비 예산 (원)</span>
              <input
                type="text"
                inputMode="numeric"
                value={budgetText}
                onChange={(e) => setBudgetText(e.target.value.replace(/[^0-9,]/g, ""))}
                placeholder="1200000"
                className="mt-1 h-11 w-full rounded-2xl bg-surface-2 px-3.5 text-sm tabular-nums text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </label>

            <div className="space-y-3 rounded-2xl bg-surface-2 p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-ink">평소 하루 생활비 기준</p>
                <span className="text-xs font-bold tabular-nums text-primary">하루 약 {formatWon(dailyTotal)}</span>
              </div>
              <p className="text-[11px] leading-4 text-muted">
                기록이 적은 첫 주에도 예측이 튀지 않게 기준을 잡아 두고, 기록이 쌓이면 실제 평균으로 자연스럽게 바뀌어요.
              </p>

              <QuizRow
                label="평소 식사·점심"
                options={LUNCH_OPTIONS}
                value={quiz.lunch}
                onChange={(lunch) => setQuiz((prev) => ({ ...prev, lunch }))}
              />
              <QuizRow
                label="카페·배달"
                options={CAFE_DELIVERY_OPTIONS}
                value={quiz.cafeDelivery}
                onChange={(cafeDelivery) => setQuiz((prev) => ({ ...prev, cafeDelivery }))}
              />
              <QuizRow
                label="평소 이동·교통"
                options={TRANSPORT_OPTIONS}
                value={quiz.transport}
                onChange={(transport) => setQuiz((prev) => ({ ...prev, transport }))}
              />
            </div>

            {!isAdjusting && (
              <div className="rounded-2xl bg-surface-2 p-3.5">
                <p className="text-xs font-semibold text-ink">카드사·은행 CSV 가져오기 (선택)</p>
                <p className="mt-0.5 text-[11px] leading-4 text-muted">
                  최근 카드 내역 CSV를 올리면 평소 생활비 평균을 바로 계산해 드려요.
                </p>
                <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="sr-only" />
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-2.5 !h-9 !text-xs"
                  onClick={() => fileRef.current?.click()}
                >
                  <IconUpload size={15} aria-hidden />
                  CSV 파일 선택
                </Button>
                {csvStatus && (
                  <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-good">
                    {csvRows.length > 0 && <IconCheck size={13} aria-hidden />}
                    {csvStatus}
                  </p>
                )}
              </div>
            )}

            <Button type="submit" size="lg" full>
              {isAdjusting
                ? "기준 저장하기"
                : csvRows.length > 0
                  ? `내역 ${csvRows.length}건과 함께 시작하기`
                  : "내 기준으로 시작하기"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

function QuizRow<V extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly QuizOption<V>[];
  value: V;
  onChange: (next: V) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-[11px] font-semibold text-ink-2">{label}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`rounded-xl px-2 py-2 text-left text-[11px] leading-tight transition ${
                active
                  ? "bg-primary-fill font-semibold text-on-primary"
                  : "bg-surface text-ink-2 ring-1 ring-line hover:text-ink"
              }`}
            >
              <span className="block">{opt.label}</span>
              <span className={`mt-0.5 block text-[10px] ${active ? "opacity-85" : "text-muted"}`}>
                {opt.hint}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

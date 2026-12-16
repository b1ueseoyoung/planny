"use client";

import { useRef, useState } from "react";
import { IconCalendarDollar, IconCheck, IconSparkles, IconUpload } from "@tabler/icons-react";
import { parseCardCsv, type ParsedCsvTransaction } from "@planny/core/csv-import";
import { useAppData } from "@/lib/store";
import { Button } from "@/components/ui/Button";

/** 첫 방문 시 샘플 데이터로 둘러볼지, 내 예산·카드 CSV로 바로 시작할지 고르는 온보딩 시트 */
export function OnboardingSheet() {
  const { completeOnboarding } = useAppData();
  const [step, setStep] = useState<"choice" | "fresh">("choice");
  const [userName, setUserName] = useState("");
  const [budgetText, setBudgetText] = useState("1200000");
  const [csvRows, setCsvRows] = useState<ParsedCsvTransaction[]>([]);
  const [csvStatus, setCsvStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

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

  function handleStartFresh(e: React.FormEvent) {
    e.preventDefault();
    const budget = Math.max(0, Math.round(Number(budgetText.replace(/,/g, "")) || 1_200_000));
    completeOnboarding({
      mode: "fresh",
      userName: userName.trim() || "나",
      budget,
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
      <div className="w-full max-w-[408px] rounded-3xl bg-surface p-6 shadow-xl shadow-shadow ring-1 ring-line">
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
                미리 채워진 샘플로 기능을 둘러보거나, 내 한 달 예산과 카드 CSV로 바로 시작할 수 있어요.
              </p>
            </div>

            <div className="space-y-2.5">
              <Button type="button" size="lg" full onClick={() => setStep("fresh")}>
                <IconCalendarDollar size={18} aria-hidden />
                내 예산·실제 데이터로 시작하기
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
          <form onSubmit={handleStartFresh} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 id="onboarding-title" className="text-lg font-bold text-ink">
                내 소비 기준 정하기
              </h2>
              <button
                type="button"
                onClick={() => setStep("choice")}
                className="text-xs font-medium text-muted hover:text-ink"
              >
                뒤로
              </button>
            </div>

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

            <Button type="submit" size="lg" full>
              {csvRows.length > 0 ? `내역 ${csvRows.length}건과 함께 시작하기` : "빈 가계부로 시작하기"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

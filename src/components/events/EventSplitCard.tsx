"use client";

import { useState } from "react";
import { IconCheck, IconCopy, IconMinus, IconPlus, IconUsers } from "@tabler/icons-react";
import { computeSplit, formatSplitShareText, type SplitRoundUnit } from "@planny/core/split";
import { formatWon } from "@planny/core/format";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

const ROUND_UNITS: { value: SplitRoundUnit; label: string }[] = [
  { value: 1, label: "1원" },
  { value: 100, label: "100원" },
  { value: 1000, label: "1천원" },
];

/** 일정 상세 화면의 더치페이(N빵) 정산 계산기 카드 */
export function EventSplitCard({
  title,
  actualTotal,
  predictedTotal,
  people = [],
}: {
  title: string;
  actualTotal: number;
  predictedTotal: number;
  people?: readonly string[];
}) {
  const defaultHeadcount = Math.max(2, people.length + 1);
  const [headcount, setHeadcount] = useState(defaultHeadcount);
  const [unit, setUnit] = useState<SplitRoundUnit>(100);
  const [copied, setCopied] = useState(false);

  const isActual = actualTotal > 0;
  const total = isActual ? actualTotal : predictedTotal;
  if (total <= 0) return null;

  const split = computeSplit(total, headcount, unit);

  async function handleCopy() {
    const text = formatSplitShareText({ title, split, people, isActual });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 클립보드 API가 제한된 환경은 무시
    }
  }

  return (
    <Card>
      <CardTitle
        right={
          <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-ink-2">
            {isActual ? "실제 지출 기준" : "예상 지출 기준"}
          </span>
        }
      >
        <span className="inline-flex items-center gap-1.5">
          <IconUsers size={16} className="text-primary" aria-hidden />
          더치페이 정산
        </span>
      </CardTitle>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-3.5">
        <div>
          <p className="text-xs text-muted">1인당 정산 금액</p>
          <p className="mt-0.5 text-2xl font-bold tabular-nums text-ink">{formatWon(split.perPerson)}</p>
          {split.headcount > 1 && (
            <p className="mt-0.5 text-[11px] text-ink-2">
              {split.headcount - 1}명에게 받을 합계 <b className="tabular-nums">{formatWon(split.receivableTotal)}</b>
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHeadcount((n) => Math.max(1, n - 1))}
            aria-label="인원 줄이기"
            className="grid size-8 place-items-center rounded-xl bg-surface text-ink ring-1 ring-line hover:bg-page"
          >
            <IconMinus size={15} aria-hidden />
          </button>
          <span className="min-w-10 text-center text-sm font-bold tabular-nums">{split.headcount}명</span>
          <button
            type="button"
            onClick={() => setHeadcount((n) => Math.min(30, n + 1))}
            aria-label="인원 늘리기"
            className="grid size-8 place-items-center rounded-xl bg-surface text-ink ring-1 ring-line hover:bg-page"
          >
            <IconPlus size={15} aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-muted">반올림:</span>
          {ROUND_UNITS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setUnit(opt.value)}
              className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                unit === opt.value ? "bg-primary-fill text-on-primary" : "bg-surface-2 text-ink-2 hover:text-ink"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <Button type="button" variant="secondary" className="!h-8 !px-3 !text-xs" onClick={handleCopy}>
          {copied ? (
            <>
              <IconCheck size={14} className="text-good" aria-hidden />
              복사됨
            </>
          ) : (
            <>
              <IconCopy size={14} aria-hidden />
              정산 문구 복사
            </>
          )}
        </Button>
      </div>

      {split.remainder !== 0 && (
        <p className="mt-2 text-[11px] text-muted">
          반올림 차액 {formatWon(Math.abs(split.remainder))}은{" "}
          {split.remainder > 0 ? "총액 기준 본인이 조금 더 부담해요." : "총액보다 조금 더 걷혀요."}
        </p>
      )}
    </Card>
  );
}

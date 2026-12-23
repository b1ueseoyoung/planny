"use client";

import { useRef, useState } from "react";
import { IconCheck, IconDownload, IconEraser, IconRotate, IconSparkles, IconTableExport, IconUpload } from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { parseBackupJson, serializeBackup } from "@planny/core/backup-json";
import { exportTransactionsToCsv } from "@planny/core/csv-export";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

/** 저장된 데이터 요약 + JSON 백업/복원 + CSV 내보내기 + 빈 가계부·샘플 초기화 */
export function DataSection({ onReset }: { onReset: () => void }) {
  const {
    data,
    fixedExpenses,
    monthlyBudgets,
    savedGoals,
    excludedCategories,
    dailyBaseline,
    replaceAppData,
    replaceBackupExtras,
    resetToMock,
    startFresh,
    reopenOnboarding,
  } = useAppData();
  const fileRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  function handleExport() {
    const json = serializeBackup(data, {
      fixedExpenses,
      monthlyBudgets,
      savedGoals,
      excludedCategories,
      dailyBaseline,
    });
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `planny-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus({ kind: "ok", text: "예산·고정 지출·목표까지 모두 백업 파일로 내려받았어요." });
  }

  function handleExportCsv() {
    if (data.transactions.length === 0) {
      setStatus({ kind: "error", text: "내보낼 소비 내역이 아직 없어요." });
      return;
    }
    const csv = exportTransactionsToCsv(data.transactions, data.events);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `planny-expenses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus({ kind: "ok", text: `지출 ${data.transactions.length}건을 엑셀 호환 CSV로 내려받았어요.` });
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    e.target.value = "";

    const parsed = parseBackupJson(raw);
    if (!parsed.ok) {
      setStatus({ kind: "error", text: parsed.error });
      return;
    }
    if (
      !window.confirm(
        `백업 파일(소비 ${parsed.data.transactions.length}건, 일정 ${parsed.data.events.length}개)로 지금 데이터를 바꿀까요?`,
      )
    ) {
      return;
    }
    replaceAppData(parsed.data);
    replaceBackupExtras({
      fixedExpenses: parsed.fixedExpenses,
      monthlyBudgets: parsed.monthlyBudgets,
      savedGoals: parsed.savedGoals,
      excludedCategories: parsed.excludedCategories,
      dailyBaseline: parsed.dailyBaseline,
    });
    onReset();
    setStatus({ kind: "ok", text: "백업 파일에서 데이터와 설정을 모두 복원했어요." });
  }

  function handleReset() {
    if (!window.confirm("저장된 데이터를 모두 지우고 샘플 데이터로 다시 시작할까요?\n되돌릴 수 없어요.")) return;
    resetToMock();
    onReset();
    setStatus({ kind: "ok", text: "샘플 데이터로 초기화했어요." });
  }

  function handleStartFresh() {
    if (!window.confirm("샘플과 기록을 모두 비우고 내 예산으로 새로 시작할까요?\n되돌릴 수 없어요.")) return;
    startFresh();
    onReset();
    setStatus({ kind: "ok", text: "빈 가계부로 초기화했어요. 이제 실제 내역을 기록해 보세요." });
  }

  return (
    <Card>
      <CardTitle>데이터</CardTitle>
      <dl className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-surface-2 p-4">
          <dt className="text-xs text-muted">소비 내역</dt>
          <dd className="mt-1 text-lg font-bold text-ink">{data.transactions.length.toLocaleString("ko-KR")}건</dd>
        </div>
        <div className="rounded-2xl bg-surface-2 p-4">
          <dt className="text-xs text-muted">일정</dt>
          <dd className="mt-1 text-lg font-bold text-ink">{data.events.length.toLocaleString("ko-KR")}개</dd>
        </div>
      </dl>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        onChange={handleImport}
        className="sr-only"
      />

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={handleExport}>
          <IconDownload size={16} aria-hidden />
          JSON 내보내기
        </Button>
        <Button variant="secondary" onClick={() => fileRef.current?.click()}>
          <IconUpload size={16} aria-hidden />
          JSON 가져오기
        </Button>
      </div>

      <Button variant="secondary" full className="mt-2" onClick={handleExportCsv}>
        <IconTableExport size={16} aria-hidden />
        지출 내역 CSV 내보내기 (엑셀용)
      </Button>

      {status && (
        <p
          role="status"
          className={`mt-3 flex items-center gap-1 text-xs font-semibold ${
            status.kind === "ok" ? "text-good" : "text-critical"
          }`}
        >
          {status.kind === "ok" && <IconCheck size={14} aria-hidden />}
          {status.text}
        </p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="ghost" full className="!text-xs text-muted" onClick={handleStartFresh}>
          <IconEraser size={15} aria-hidden />
          빈 가계부로 시작
        </Button>
        <Button variant="ghost" full className="!text-xs text-muted" onClick={handleReset}>
          <IconRotate size={15} aria-hidden />
          샘플로 초기화
        </Button>
      </div>
      <Button variant="ghost" full className="mt-1 !text-xs text-ai" onClick={reopenOnboarding}>
        <IconSparkles size={14} aria-hidden />
        시작 가이드 다시 보기 (홈에서 열림)
      </Button>
    </Card>
  );
}

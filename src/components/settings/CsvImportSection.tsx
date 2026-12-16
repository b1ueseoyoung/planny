"use client";

import { useRef, useState } from "react";
import { IconCheck, IconDownload, IconFileSpreadsheet, IconUpload } from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { parseCardCsv, SAMPLE_CSV, type CsvImportResult } from "@planny/core/csv-import";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { formatWon } from "@planny/core/format";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

/** 카드사·은행 내역 CSV 파일을 읽어 거래 목록으로 가져온다 */
export function CsvImportSection() {
  const { data, importTransactions } = useAppData();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<CsvImportResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMessage(null);
    const text = await file.text();
    const parsed = parseCardCsv(text, data.transactions);
    setFileName(file.name);
    setPreview(parsed);
    e.target.value = "";
  }

  function confirmImport() {
    if (!preview || preview.rows.length === 0) return;
    const added = importTransactions(preview.rows);
    setMessage(`${added}건의 소비 내역을 가져왔어요.`);
    setPreview(null);
    setFileName(null);
  }

  function downloadSample() {
    const blob = new Blob([`\uFEFF${SAMPLE_CSV}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "planny-sample-card.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card>
      <CardTitle
        right={
          <button
            type="button"
            onClick={downloadSample}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            <IconDownload size={13} aria-hidden />
            예시 CSV
          </button>
        }
      >
        카드 내역 CSV 가져오기
      </CardTitle>

      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink-2">
          <IconFileSpreadsheet size={18} aria-hidden />
        </span>
        <p className="text-xs leading-5 text-muted">
          이용일자·가맹점명·이용금액 열이 있는 카드사/은행 CSV 파일을 올리면 카테고리를 자동으로 분류해 추가해요.
          이미 있는 내역은 중복으로 들어가지 않아요.
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv,text/plain"
        onChange={handleFile}
        className="sr-only"
      />

      <Button variant="secondary" full className="mt-3" onClick={() => inputRef.current?.click()}>
        <IconUpload size={16} aria-hidden />
        CSV 파일 고르기
      </Button>

      {preview && (
        <div className="mt-3 space-y-3 rounded-2xl bg-surface-2 p-3.5 ring-1 ring-line">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-ink">{fileName}</span>
            <span className="shrink-0 text-ink-2">
              새 내역 <b>{preview.rows.length}건</b>
              {preview.skippedDuplicates > 0 && ` · 중복 ${preview.skippedDuplicates}건 제외`}
            </span>
          </div>

          {preview.rows.length === 0 ? (
            <p className="text-xs text-muted">
              새로 추가할 내역이 없어요.
              {preview.skippedInvalid > 0 && ` (형식이 다르거나 취소된 행 ${preview.skippedInvalid}건 제외)`}
            </p>
          ) : (
            <>
              <ul className="space-y-1.5 text-xs">
                {preview.rows.slice(0, 5).map((row, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span className="truncate text-ink-2">
                      {row.date} · {row.merchant} ({CATEGORY_LABEL[row.category]})
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-ink">{formatWon(row.amount)}</span>
                  </li>
                ))}
                {preview.rows.length > 5 && (
                  <li className="text-muted">외 {preview.rows.length - 5}건 더 있어요</li>
                )}
              </ul>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" className="!h-9 !px-3 !text-xs" onClick={() => setPreview(null)}>
                  취소
                </Button>
                <Button className="!h-9 !px-4 !text-xs" onClick={confirmImport}>
                  {preview.rows.length}건 가져오기
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {message && (
        <p role="status" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-good">
          <IconCheck size={14} aria-hidden />
          {message}
        </p>
      )}
    </Card>
  );
}

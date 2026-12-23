"use client";

import { useRef, useState } from "react";
import { IconCalendarDown, IconCalendarUp, IconCheck } from "@tabler/icons-react";
import type { EventPrediction } from "@planny/core/types";
import { useAppData } from "@/lib/store";
import { formatRangeKo } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { predictionTotal } from "@planny/core/forecast";
import { buildHistorySummary } from "@planny/core/history";
import { exportEventsToIcs, parseIcsEvents } from "@planny/core/ics";
import { estimateCosts } from "@planny/core/predict/estimate";
import { understandByRules } from "@planny/core/predict/rules";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

interface PreviewIcsEvent {
  uid: string;
  prediction: EventPrediction;
  total: number;
}

/** 구글·애플 캘린더(.ics) 일정 가져오기(예상 지출 자동 계산) 및 내보내기 */
export function CalendarIcsSection() {
  const { data, today, dailyBaseline, addEvent } = useAppData();
  const fileRef = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<PreviewIcsEvent[]>([]);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    e.target.value = "";

    const parsed = parseIcsEvents(raw);
    if (parsed.length === 0) {
      setPreviews([]);
      setStatus({ kind: "error", text: ".ics 파일에서 일정을 찾지 못했어요." });
      return;
    }

    const existingKeys = new Set(data.events.map((ev) => `${ev.startDate}|${ev.title.trim().toLowerCase()}`));
    const history = buildHistorySummary(data, today, dailyBaseline);
    const fresh = parsed.filter((ev) => !existingKeys.has(`${ev.startDate}|${ev.title.trim().toLowerCase()}`));

    if (fresh.length === 0) {
      setPreviews([]);
      setStatus({ kind: "ok", text: `불러온 ${parsed.length}건이 모두 이미 등록된 일정이에요.` });
      return;
    }

    const nextPreviews: PreviewIcsEvent[] = fresh.slice(0, 40).map((ev) => {
      const sentence = ev.location ? `${ev.location} ${ev.title}` : ev.title;
      const understood = understandByRules({
        text: sentence,
        defaultDate: ev.startDate,
        today,
        history,
      });
      const prediction = estimateCosts(
        {
          ...understood,
          title: ev.title,
          startDate: ev.startDate,
          endDate: ev.endDate,
          location: ev.location ?? understood.location,
        },
        history,
        "rules",
      );
      return {
        uid: ev.uid,
        prediction,
        total: predictionTotal(prediction),
      };
    });

    setPreviews(nextPreviews);
    setStatus({
      kind: "ok",
      text: `새 일정 ${nextPreviews.length}건의 예상 지출을 계산했어요${
        parsed.length > fresh.length ? ` (중복 ${parsed.length - fresh.length}건 제외)` : ""
      }.`,
    });
  }

  function handleImportAll() {
    for (const item of previews) {
      addEvent(item.prediction, "mock");
    }
    const count = previews.length;
    setPreviews([]);
    setStatus({ kind: "ok", text: `외부 캘린더 일정 ${count}건을 Planny에 추가했어요.` });
  }

  function handleExport() {
    if (data.events.length === 0) {
      setStatus({ kind: "error", text: "내보낼 일정이 아직 없어요." });
      return;
    }
    const ics = exportEventsToIcs(data.events);
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `planny-calendar-${today}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    setStatus({ kind: "ok", text: `일정 ${data.events.length}건을 .ics 파일로 내려받았어요.` });
  }

  return (
    <Card>
      <CardTitle>외부 캘린더 연동 (.ics)</CardTitle>
      <p className="text-xs leading-5 text-muted">
        구글·애플 캘린더에서 내보낸 `.ics` 파일을 올리면 일정을 한 번에 가져오고 예상 지출을 자동 계산해 드려요.
      </p>

      <input ref={fileRef} type="file" accept=".ics,text/calendar" onChange={handleFileChange} className="sr-only" />

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => fileRef.current?.click()}>
          <IconCalendarDown size={16} aria-hidden />
          .ics 가져오기
        </Button>
        <Button variant="secondary" onClick={handleExport}>
          <IconCalendarUp size={16} aria-hidden />
          .ics 내보내기
        </Button>
      </div>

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

      {previews.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <ul className="max-h-56 space-y-1.5 overflow-y-auto">
            {previews.map((item) => (
              <li
                key={item.uid}
                className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">{item.prediction.title}</p>
                  <p className="truncate text-[11px] text-muted">
                    {formatRangeKo(item.prediction.startDate, item.prediction.endDate)}
                    {item.prediction.location ? ` · ${item.prediction.location}` : ""}
                  </p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums">예상 {formatWon(item.total)}</span>
                <button
                  type="button"
                  onClick={() => setPreviews((prev) => prev.filter((p) => p.uid !== item.uid))}
                  aria-label="일정 제외"
                  className="text-muted hover:text-critical"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <Button full className="!h-9 !text-xs" onClick={handleImportAll}>
            {previews.length}개 일정 캘린더에 추가하기
          </Button>
        </div>
      )}
    </Card>
  );
}

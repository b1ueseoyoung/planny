"use client";

import { useState } from "react";
import Link from "next/link";
import { IconAlertTriangle, IconBell, IconChevronRight, IconX } from "@tabler/icons-react";
import type { AlertSeverity, SmartAlert } from "@planny/core/alerts";

const DISMISSED_KEY = "planny:dismissed-alerts:v1";

function loadDismissed(today: string): string[] {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { date?: string; ids?: string[] };
    if (parsed.date !== today || !Array.isArray(parsed.ids)) return [];
    return parsed.ids;
  } catch {
    return [];
  }
}

function saveDismissed(today: string, ids: string[]) {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify({ date: today, ids }));
  } catch {
    // 무시
  }
}

const SEVERITY_STYLE: Record<AlertSeverity, { ring: string; iconBg: string; iconText: string }> = {
  critical: { ring: "ring-critical/35", iconBg: "bg-critical/15", iconText: "text-critical" },
  warning: { ring: "ring-warning/35", iconBg: "bg-warning/15", iconText: "text-warning" },
  info: { ring: "ring-line", iconBg: "bg-ai/15", iconText: "text-ai" },
};

/** 홈 상단 스마트 알림 배너 (가장 중요한 알림 1건을 보여주고, 오늘 하루 닫을 수 있다) */
export function AlertBanner({ alerts, today }: { alerts: SmartAlert[]; today: string }) {
  const [dismissed, setDismissed] = useState<string[]>(() => loadDismissed(today));
  const visible = alerts.filter((a) => !dismissed.includes(a.id));
  const top = visible[0];
  if (!top) return null;

  const style = SEVERITY_STYLE[top.severity];

  function dismiss(id: string) {
    const next = [...new Set([...dismissed, id])];
    setDismissed(next);
    saveDismissed(today, next);
  }

  return (
    <section
      aria-label="스마트 알림"
      className={`rounded-2xl bg-surface p-3.5 ring-1 ${style.ring}`}
    >
      <div className="flex items-start gap-3">
        <span className={`grid size-8 shrink-0 place-items-center rounded-xl ${style.iconBg} ${style.iconText}`}>
          {top.severity === "info" ? <IconBell size={16} aria-hidden /> : <IconAlertTriangle size={16} aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-ink">{top.title}</p>
          <p className="mt-0.5 text-[11px] leading-4 text-ink-2">{top.body}</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <Link
              href={top.href}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:opacity-80"
            >
              {top.cta}
              <IconChevronRight size={14} aria-hidden />
            </Link>
            {visible.length > 1 && (
              <span className="text-[11px] text-muted">외 알림 {visible.length - 1}건</span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => dismiss(top.id)}
          aria-label="알림 닫기"
          className="grid size-7 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
        >
          <IconX size={15} aria-hidden />
        </button>
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { IconCircleCheck, IconInfoCircle, IconSparkles } from "@tabler/icons-react";
import { Card, CardTitle } from "@/components/ui/Card";

interface StatusPayload {
  activeProvider: "openai" | "gemini" | "claude" | "rules";
  configured: {
    openai: boolean;
    gemini: boolean;
    claude: boolean;
  };
  forcedProvider: "openai" | "gemini" | "claude" | "rules" | null;
  serverConfigured: boolean;
}

const PROVIDER_LABEL: Record<StatusPayload["activeProvider"], string> = {
  openai: "OpenAI 연결됨",
  gemini: "Gemini 연결됨",
  claude: "Claude 연결됨",
  rules: "규칙 기반 (AI 키 미설정)",
};

const PROVIDER_NAME: Record<Exclude<StatusPayload["activeProvider"], "rules">, string> = {
  openai: "OpenAI",
  gemini: "Gemini",
  claude: "Claude",
};

/** GET /api/status로 서버에 설정된 AI 예측 엔진 상태를 확인해 보여준다 */
export function AiStatusSection() {
  const [status, setStatus] = useState<StatusPayload | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/status")
      .then((res) => (res.ok ? (res.json() as Promise<StatusPayload>) : null))
      .then((payload) => {
        if (active && payload) setStatus(payload);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const isAiConnected =
    status?.activeProvider === "openai" ||
    status?.activeProvider === "gemini" ||
    status?.activeProvider === "claude";

  return (
    <Card>
      <CardTitle
        right={
          status && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                isAiConnected ? "bg-ai/15 text-ai" : "bg-surface-2 text-ink-2"
              }`}
            >
              {isAiConnected ? (
                <IconCircleCheck size={13} className="text-good" aria-hidden />
              ) : (
                <IconInfoCircle size={13} className="text-muted" aria-hidden />
              )}
              {PROVIDER_LABEL[status.activeProvider]}
            </span>
          )
        }
      >
        AI 연결 상태
      </CardTitle>

      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ai/15 text-ai">
          <IconSparkles size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-1 text-xs leading-5 text-ink-2">
          {!status ? (
            <p className="text-muted">연결 상태를 확인하고 있어요…</p>
          ) : isAiConnected && status.activeProvider !== "rules" ? (
            <p>
              일정 문장을 <b className="text-ink">{PROVIDER_NAME[status.activeProvider]}</b>가 이해하고,
              금액은 내 과거 소비 기록을 우선해 계산해요.
            </p>
          ) : (
            <p>
              지금은 규칙 기반 예측으로 동작해요. 서버 환경 변수(로컬은{" "}
              <code className="rounded bg-surface-2 px-1 py-0.5">.env.local</code>)에{" "}
              <code className="rounded bg-surface-2 px-1 py-0.5">OPENAI_API_KEY</code>,{" "}
              <code className="rounded bg-surface-2 px-1 py-0.5">GEMINI_API_KEY</code> 또는{" "}
              <code className="rounded bg-surface-2 px-1 py-0.5">ANTHROPIC_API_KEY</code>를 넣으면 AI 예측이 켜져요.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

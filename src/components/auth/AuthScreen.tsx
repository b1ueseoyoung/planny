"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { IconAlertTriangle, IconCloud, IconLoader2 } from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { resolveUploadLocal, type AuthMode } from "@planny/core/session-reset";

export function AuthScreen() {
  const router = useRouter();
  const { data, auth } = useAppData();

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userName, setUserName] = useState(data.userName !== "나" ? data.userName : "");
  // 사용자가 직접 바꾸기 전(null)에는 모드별 기본값을 따르고, 바꾼 뒤에는 탭을 옮겨도 그 값을 지킨다
  const [uploadChoice, setUploadChoice] = useState<boolean | null>(null);
  const uploadLocal = resolveUploadLocal(uploadChoice, mode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit =
    email.trim().includes("@") &&
    (mode === "login" ? password.length > 0 : password.length >= 8) &&
    !submitting;

  const deviceCounts = `소비 ${data.transactions.length}건 · 일정 ${data.events.length}개`;
  const uploadHint =
    mode === "login"
      ? uploadLocal
        ? `켜면 서버에 있던 데이터가 모두 사라지고 이 기기의 ${deviceCounts}로 바뀌어요.`
        : "끄면 이 기기의 데이터 대신 서버에 저장된 데이터를 불러와요."
      : uploadLocal
        ? `이 기기의 ${deviceCounts}를 새 계정에 저장해요.`
        : "끄면 이 기기의 데이터 대신 서버 데이터(새 계정은 비어 있어요)를 불러와요.";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);

    const result =
      mode === "login"
        ? await auth.login(email.trim(), password, uploadLocal)
        : await auth.signup(email.trim(), password, userName.trim() || undefined, uploadLocal);

    setSubmitting(false);
    if (!result.ok) {
      setError(result.error ?? "요청을 처리하지 못했어요.");
      return;
    }
    router.push("/settings");
  }

  return (
    <div>
      <PageHeader
        title={mode === "login" ? "로그인" : "회원가입"}
        subtitle="서버에 연결하면 여러 기기에서 일정과 소비 내역을 함께 쓸 수 있어요"
        backHref="/settings"
      />

      <div className="space-y-4 px-5">
        {!auth.loading && !auth.serverConfigured && (
          <Card className="flex items-start gap-3">
            <IconCloud size={20} className="mt-0.5 shrink-0 text-warning" aria-hidden />
            <div className="text-xs leading-5 text-ink-2">
              <p className="font-semibold text-ink">서버 주소가 아직 설정되지 않았어요</p>
              <p className="mt-1">
                <code className="rounded bg-surface-2 px-1 py-0.5">.env.local</code>에{" "}
                <code className="rounded bg-surface-2 px-1 py-0.5">PLANNY_SERVER_URL=http://localhost:8080</code>을 넣고
                Spring Boot 서버(<code className="rounded bg-surface-2 px-1 py-0.5">server/</code>)를 실행해 주세요.
              </p>
            </div>
          </Card>
        )}

        <div role="tablist" aria-label="인증 방식" className="grid grid-cols-2 gap-1 rounded-2xl bg-surface-2 p-1">
          {(
            [
              ["login", "로그인"],
              ["signup", "회원가입"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              onClick={() => {
                setMode(value);
                setError(null);
              }}
              className={`h-10 rounded-xl text-sm font-semibold transition ${
                mode === value ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink-2"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <Card>
          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block">
              <span className="text-xs font-medium text-muted">이메일</span>
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1 block h-11 w-full rounded-xl bg-surface-2 px-3 text-sm text-ink outline-none ring-1 ring-line placeholder:text-muted focus:ring-2 focus:ring-primary"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-muted">
                비밀번호 {mode === "signup" && "(8자 이상)"}
              </span>
              <input
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "signup" ? 8 : 1}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signup" ? "8자 이상 입력해 주세요" : "비밀번호"}
                className="mt-1 block h-11 w-full rounded-xl bg-surface-2 px-3 text-sm text-ink outline-none ring-1 ring-line placeholder:text-muted focus:ring-2 focus:ring-primary"
              />
            </label>

            {mode === "signup" && (
              <label className="block">
                <span className="text-xs font-medium text-muted">이름 (선택)</span>
                <input
                  type="text"
                  maxLength={20}
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="비워 두면 '나'로 저장돼요"
                  className="mt-1 block h-11 w-full rounded-xl bg-surface-2 px-3 text-sm text-ink outline-none ring-1 ring-line placeholder:text-muted focus:ring-2 focus:ring-primary"
                />
              </label>
            )}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl bg-surface-2 p-3 text-xs leading-5 text-ink-2">
              <input
                type="checkbox"
                checked={uploadLocal}
                onChange={(e) => setUploadChoice(e.target.checked)}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                <b className="text-ink">이 기기의 데이터를 서버로 올리기</b>
                <span className="block text-muted">{uploadHint}</span>
              </span>
            </label>

            {error && (
              <p role="alert" className="flex items-start gap-1.5 rounded-xl bg-critical/10 px-3 py-2 text-xs font-medium text-critical">
                <IconAlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
                {error}
              </p>
            )}

            <Button type="submit" size="lg" full disabled={!canSubmit}>
              {submitting && <IconLoader2 size={18} className="animate-spin" aria-hidden />}
              {mode === "login" ? "로그인하기" : "가입하고 시작하기"}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

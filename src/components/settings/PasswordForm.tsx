"use client";

import { useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { Button } from "@/components/ui/Button";

const MIN_LENGTH = 8;

/** 비밀번호 바꾸기. 비밀번호를 찾는 기능이 없어서 잘못 적지 않게 새 비밀번호를 두 번 받는다. */
export function PasswordForm({ email, onChanged, onCancel }: { email: string; onChanged: () => void; onCancel: () => void }) {
  const { auth } = useAppData();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeated, setRepeated] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = current.length > 0 && next.length >= MIN_LENGTH && repeated.length > 0 && !submitting;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    if (next !== repeated) {
      setError("새 비밀번호 두 개가 서로 달라요. 다시 확인해 주세요.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await auth.changePassword(current, next);
    setSubmitting(false);
    if (result.ok) onChanged();
    else setError(result.error ?? "비밀번호를 바꾸지 못했어요.");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-2xl bg-surface-2 p-3.5">
      {/* 비밀번호 관리자가 어느 계정의 비밀번호인지 알 수 있게 넣는다 */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <PasswordInput label="지금 비밀번호" autoComplete="current-password" value={current} onChange={setCurrent} />
      <PasswordInput label="새 비밀번호 (8자 이상)" autoComplete="new-password" value={next} onChange={setNext} />
      <PasswordInput label="새 비밀번호 한 번 더" autoComplete="new-password" value={repeated} onChange={setRepeated} />
      <p className="text-xs leading-5 text-muted">바꾸면 다른 기기에서는 로그아웃돼요. 이 브라우저는 그대로 쓸 수 있어요.</p>
      {error && (
        <p role="alert" className="text-xs font-medium leading-5 text-critical">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="ghost" disabled={submitting} onClick={onCancel}>
          취소
        </Button>
        <Button type="submit" disabled={!canSubmit}>
          {submitting && <IconLoader2 size={16} className="animate-spin" aria-hidden />}
          바꾸기
        </Button>
      </div>
    </form>
  );
}

function PasswordInput({
  label,
  autoComplete,
  value,
  onChange,
}: {
  label: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-muted">{label}</span>
      <input
        type="password"
        autoComplete={autoComplete}
        required
        maxLength={128}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 block h-11 w-full rounded-xl bg-surface px-3 text-sm text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary"
      />
    </label>
  );
}

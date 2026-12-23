"use client";

import { useState } from "react";
import {
  IconCloudCheck,
  IconCloudOff,
  IconCloudUpload,
  IconLock,
  IconLogin,
  IconLogout,
  IconRefresh,
  IconUserX,
} from "@tabler/icons-react";
import { useAppData } from "@/lib/store";
import { Card, CardTitle } from "@/components/ui/Card";
import { Button, LinkButton } from "@/components/ui/Button";
import { PasswordForm } from "./PasswordForm";

/** 계정 및 Spring Boot 서버 동기화 상태 카드 */
export function AccountSection({ onSync }: { onSync: () => void }) {
  const { auth } = useAppData();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);

  async function handleUpload() {
    setBusy(true);
    setMessage(null);
    const res = await auth.uploadLocalDataToServer();
    setBusy(false);
    if (res.ok) {
      setMessage("기기 데이터를 서버에 올렸어요.");
      onSync();
    } else {
      setMessage(res.error ?? "업로드에 실패했어요.");
    }
  }

  async function handlePull() {
    setBusy(true);
    setMessage(null);
    const res = await auth.pullFromServer();
    setBusy(false);
    if (res.ok) {
      setMessage("서버의 최신 데이터를 불러왔어요.");
      onSync();
    } else {
      setMessage(res.error ?? "불러오기에 실패했어요.");
    }
  }

  async function handleLogout() {
    setBusy(true);
    setMessage(null);
    const res = await auth.logout();
    setBusy(false);
    // 예산과 이름 입력칸에 앞 계정의 값이 남지 않게 폼을 새로 그린다
    if (res.ok) onSync();
    setMessage(
      res.ok
        ? "로그아웃했어요. 계정 데이터를 이 기기에서 지웠고, 다시 로그인하면 서버에서 불러와요."
        : (res.error ?? "로그아웃하지 못했어요."),
    );
  }

  async function handleDeleteAccount() {
    if (
      !window.confirm(
        "서버 계정을 탈퇴할까요?\n서버에 저장된 계정 정보, 일정, 거래 기록이 모두 삭제되며 되돌릴 수 없어요.",
      )
    ) {
      return;
    }
    setBusy(true);
    setMessage(null);
    const res = await auth.deleteAccount();
    setBusy(false);
    if (res.ok) {
      setMessage("계정을 탈퇴했어요. 현재 브라우저 데이터는 로컬에 남아 있어요.");
    } else {
      setMessage(res.error ?? "계정 탈퇴에 실패했어요.");
    }
  }

  return (
    <Card>
      <CardTitle
        right={
          !auth.loading && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                auth.authenticated ? "bg-good/15 text-good" : "bg-surface-2 text-ink-2"
              }`}
            >
              {auth.authenticated ? (
                <>
                  <IconCloudCheck size={13} aria-hidden />
                  서버 동기화 중
                </>
              ) : (
                <>
                  <IconCloudOff size={13} aria-hidden />
                  로컬 저장
                </>
              )}
            </span>
          )
        }
      >
        계정 · 서버 동기화
      </CardTitle>

      {auth.authenticated && auth.user ? (
        <div className="space-y-3">
          <div className="rounded-2xl bg-surface-2 p-3.5">
            <p className="text-xs text-muted">로그인된 계정</p>
            <p className="mt-0.5 truncate text-sm font-semibold text-ink">{auth.user.email}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" disabled={busy} onClick={handleUpload} className="!text-xs">
              <IconCloudUpload size={15} aria-hidden />
              기기 데이터 올리기
            </Button>
            <Button variant="secondary" disabled={busy} onClick={handlePull} className="!text-xs">
              <IconRefresh size={15} aria-hidden />
              서버에서 불러오기
            </Button>
          </div>
          {passwordOpen ? (
            <PasswordForm
              email={auth.user.email}
              onCancel={() => setPasswordOpen(false)}
              onChanged={() => {
                setPasswordOpen(false);
                setMessage("비밀번호를 바꿨어요. 다른 기기에서는 새 비밀번호로 다시 로그인해 주세요.");
              }}
            />
          ) : (
            <Button
              variant="secondary"
              full
              disabled={busy}
              onClick={() => {
                setMessage(null);
                setPasswordOpen(true);
              }}
              className="!text-xs"
            >
              <IconLock size={15} aria-hidden />
              비밀번호 바꾸기
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" disabled={busy} onClick={handleLogout} className="!text-xs text-muted">
              <IconLogout size={15} aria-hidden />
              로그아웃
            </Button>
            <Button variant="ghost" disabled={busy} onClick={handleDeleteAccount} className="!text-xs !text-critical">
              <IconUserX size={15} aria-hidden />
              계정 탈퇴
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs leading-5 text-muted">
            {auth.serverConfigured
              ? "로그인하면 httpOnly 쿠키 세션으로 Spring Boot 서버에 데이터가 자동 저장되고, 다른 기기에서도 이어서 볼 수 있어요."
              : "지금은 브라우저에만 저장돼요. .env.local에 PLANNY_SERVER_URL을 설정하고 서버를 실행하면 로그인·동기화를 쓸 수 있어요."}
          </p>
          <LinkButton href="/login" variant={auth.serverConfigured ? "primary" : "secondary"} full>
            <IconLogin size={16} aria-hidden />
            로그인 · 회원가입
          </LinkButton>
        </div>
      )}

      {(message || auth.syncError) && (
        <p role="status" className={`mt-3 text-xs font-medium ${auth.syncError ? "text-critical" : "text-ink-2"}`}>
          {auth.syncError ?? message}
        </p>
      )}
    </Card>
  );
}

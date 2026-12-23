"use client";

import { useState } from "react";
import Link from "next/link";
import { AccountSection } from "./AccountSection";
import { BudgetForm } from "./BudgetForm";
import { ProfileForm } from "./ProfileForm";
import { DataSection } from "./DataSection";
import { ThemeSection } from "./ThemeSection";
import { FixedExpenseSection } from "./FixedExpenseSection";
import { CsvImportSection } from "./CsvImportSection";
import { CalendarIcsSection } from "./CalendarIcsSection";
import { AiStatusSection } from "./AiStatusSection";

export function SettingsView() {
  // 샘플 데이터로 초기화하거나 복원·동기화하면 입력칸도 새 값으로 다시 그리기 위한 키
  const [formKey, setFormKey] = useState(0);
  const refreshForms = () => setFormKey((k) => k + 1);

  return (
    <div className="space-y-4 px-5 pb-8">
      <AccountSection onSync={refreshForms} />
      <BudgetForm key={`budget-${formKey}`} />
      <ProfileForm key={`profile-${formKey}`} />
      <FixedExpenseSection />
      <CsvImportSection />
      <CalendarIcsSection />
      <ThemeSection />
      <AiStatusSection />
      <DataSection onReset={refreshForms} />
      <section className="flex items-center justify-between rounded-2xl border border-line bg-surface px-5 py-4 text-sm">
        <span className="text-muted">개인정보 수집·이용 및 계정 삭제 안내</span>
        <Link href="/privacy" className="font-medium text-primary hover:underline">
          개인정보 처리방침
        </Link>
      </section>
    </div>
  );
}

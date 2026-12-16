"use client";

import { useState } from "react";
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
    <div className="space-y-4 px-5">
      <AccountSection onSync={refreshForms} />
      <BudgetForm key={`budget-${formKey}`} />
      <ProfileForm key={`profile-${formKey}`} />
      <FixedExpenseSection />
      <CsvImportSection />
      <CalendarIcsSection />
      <ThemeSection />
      <AiStatusSection />
      <DataSection onReset={refreshForms} />
    </div>
  );
}

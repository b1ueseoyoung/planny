import { Suspense } from "react";
import type { Metadata } from "next";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { EventDetailScreen } from "@/components/events/EventDetailScreen";

export const metadata: Metadata = {
  title: "일정 상세",
};

// 일정 상세: 예측 금액·날짜 수정, 예측 근거 확인, 끝난 일정에 실제 지출 연결
export default function EventDetailPage() {
  return (
    <ClientOnly>
      <Suspense>
        <EventDetailScreen />
      </Suspense>
    </ClientOnly>
  );
}

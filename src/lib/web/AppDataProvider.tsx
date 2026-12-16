"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { AppDataStoreProvider } from "@/lib/store";
import { webPlatform } from "./platform";

const noopSubscribe = () => () => {};

/** 서버 렌더링 중엔 false, 브라우저에 마운트된 뒤엔 true */
export function useIsClient() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/**
 * localStorage와 오늘 날짜는 브라우저에서만 알 수 있어서, 데이터는 브라우저에서만 만든다.
 * 서버에서는 children만 그리고, 데이터가 필요한 화면은 <ClientOnly>로 감싸서 브라우저에서만 그린다.
 */
export function AppDataProvider({ children }: { children: ReactNode }) {
  const isClient = useIsClient();
  if (!isClient) return <>{children}</>;
  return <AppDataStoreProvider platform={webPlatform}>{children}</AppDataStoreProvider>;
}

// 앱 전역에서 결제 알림 대기함 스토어와 Android NotificationListenerService를 연결하는 훅·브리지.

import { useAppData } from "@planny/store";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { getPaymentNotificationBridge } from "@/native/payment-notification-runtime";
import { getMobileStorage } from "@/storage/expo-stores";
import {
  createPaymentInboxStore,
  type PaymentInboxSnapshot,
  type PaymentInboxStore,
} from "@/storage/payment-inbox-store";

let cachedInboxStore: PaymentInboxStore | null = null;

export function getPaymentInboxStore(): PaymentInboxStore {
  if (!cachedInboxStore) {
    cachedInboxStore = createPaymentInboxStore(getMobileStorage());
  }
  return cachedInboxStore;
}

export function usePaymentInbox(): PaymentInboxSnapshot & { store: PaymentInboxStore } {
  const store = getPaymentInboxStore();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { ...snapshot, store };
}

/**
 * Android 네이티브 알림 리스너의 필터를 설정과 동기화하고,
 * 앱 시작·포그라운드 복귀·실시간 수신 시 알림을 대기함으로 가져온다.
 */
export function PaymentInboxSyncBridge() {
  const { data, today } = useAppData();
  const { settings, store } = usePaymentInbox();
  const latestRef = useRef({ data, today });

  useEffect(() => {
    latestRef.current = { data, today };
  }, [data, today]);

  useEffect(() => {
    const bridge = getPaymentNotificationBridge();
    if (!bridge.isAvailable()) return;
    void bridge.syncFilter(settings.enabled, settings.enabledAppIds);
  }, [settings.enabled, settings.enabledAppIds]);

  useEffect(() => {
    const bridge = getPaymentNotificationBridge();
    if (!bridge.isAvailable() || !settings.enabled) return;

    const drain = async () => {
      const queued = await bridge.drainQueued();
      if (queued.length === 0) return;
      // 네이티브 큐는 최신순으로 쌓이므로 오래된 알림부터 순서대로 반영해 승인→취소 순서를 지킨다
      const { data: currentData, today: currentToday } = latestRef.current;
      for (const item of [...queued].reverse()) {
        store.ingest(item, {
          today: currentToday,
          existingTransactions: currentData.transactions,
          events: currentData.events,
        });
      }
    };

    void drain();

    const unsubscribeLive = bridge.subscribe((notification) => {
      const { data: currentData, today: currentToday } = latestRef.current;
      store.ingest(notification, {
        today: currentToday,
        existingTransactions: currentData.transactions,
        events: currentData.events,
      });
    });

    let prevState = AppState.currentState;
    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (prevState !== "active" && nextState === "active") {
        void drain();
      }
      prevState = nextState;
    });

    return () => {
      unsubscribeLive();
      appStateSub.remove();
    };
  }, [settings.enabled, store]);

  return null;
}

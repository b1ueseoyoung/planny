// Android NotificationListenerService 네이티브 모듈의 안전한 JS 브리지.
// - Android APK(네이티브 빌드)에서는 실제 NotificationListenerService와 통신한다.
// - Expo Go·iOS·테스트 환경에서는 크래시 없이 isAvailable()=false로 동작한다.

import { packagesForEnabledApps, type RawPaymentNotification } from "@planny/core/payment-inbox";

export interface NativePaymentListenerSpec {
  isPermissionGranted(): Promise<boolean>;
  openNotificationAccessSettings(): Promise<boolean>;
  configureFilter(enabled: boolean, allowedPackages: string[]): Promise<boolean>;
  drainQueuedNotifications(): Promise<string>;
}

export interface PaymentListenerBridge {
  isAvailable(): boolean;
  isPermissionGranted(): Promise<boolean>;
  openSettings(): Promise<boolean>;
  syncFilter(enabled: boolean, enabledAppIds: readonly string[]): Promise<void>;
  drainQueued(): Promise<RawPaymentNotification[]>;
  subscribe(onNotification: (item: RawPaymentNotification) => void): () => void;
}

const LIVE_EVENT_NAME = "PlannyPaymentNotification";

export function parseRawNotificationObject(raw: unknown): RawPaymentNotification | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.packageName !== "string" || !obj.packageName.trim()) return null;
  const title = typeof obj.title === "string" ? obj.title : "";
  const text = typeof obj.text === "string" ? obj.text : "";
  if (!title.trim() && !text.trim()) return null;
  const postedAt = typeof obj.postedAt === "number" && Number.isFinite(obj.postedAt) ? obj.postedAt : Date.now();
  return {
    ...(typeof obj.id === "string" ? { id: obj.id } : {}),
    packageName: obj.packageName.trim(),
    title,
    text,
    postedAt,
  };
}

export function parseNotificationJsonList(rawJson: string): RawPaymentNotification[] {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    const items: RawPaymentNotification[] = [];
    for (const entry of parsed) {
      const item = parseRawNotificationObject(entry);
      if (item) items.push(item);
    }
    return items;
  } catch {
    return [];
  }
}

export interface BridgeFactoryOptions {
  platformOs: string;
  nativeModule: NativePaymentListenerSpec | null | undefined;
  addEventListener?: (eventName: string, handler: (payload: string) => void) => { remove: () => void };
}

export function createPaymentNotificationBridge(options: BridgeFactoryOptions): PaymentListenerBridge {
  const mod = options.platformOs === "android" ? (options.nativeModule ?? null) : null;

  return {
    isAvailable: () => mod !== null,

    async isPermissionGranted() {
      if (!mod) return false;
      try {
        return Boolean(await mod.isPermissionGranted());
      } catch {
        return false;
      }
    },

    async openSettings() {
      if (!mod) return false;
      try {
        return Boolean(await mod.openNotificationAccessSettings());
      } catch {
        return false;
      }
    },

    async syncFilter(enabled, enabledAppIds) {
      if (!mod) return;
      const packages = packagesForEnabledApps(enabledAppIds);
      try {
        await mod.configureFilter(enabled, packages);
      } catch {
        // 네이티브 필터 동기화 실패는 다음 포그라운드 복귀 때 다시 시도한다
      }
    },

    async drainQueued() {
      if (!mod) return [];
      try {
        const raw = await mod.drainQueuedNotifications();
        return parseNotificationJsonList(raw);
      } catch {
        return [];
      }
    },

    subscribe(onNotification) {
      if (!mod || !options.addEventListener) return () => undefined;
      const sub = options.addEventListener(LIVE_EVENT_NAME, (json) => {
        try {
          const item = parseRawNotificationObject(JSON.parse(json));
          if (item) onNotification(item);
        } catch {
          // 잘못된 페이로드는 무시한다
        }
      });
      return () => sub.remove();
    },
  };
}

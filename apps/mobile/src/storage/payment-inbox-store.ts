// 결제 알림 자동 기록 설정과 '확인할 결제' 대기함을 기기 내 SQLite에 저장하고 화면 간 동기화한다.
// 알림 원문이나 대기 항목은 서버로 전송하지 않으며, 사용자가 확인한 항목만 지출(Transaction)로 저장된다.

import {
  DEFAULT_ENABLED_PAYMENT_APP_IDS,
  DEFAULT_PAYMENT_INBOX_SETTINGS,
  ingestPaymentNotification,
  type IngestNotificationResult,
  type PaymentInboxSettings,
  type PendingPaymentItem,
  type RawPaymentNotification,
} from "@planny/core/payment-inbox";
import type { KeyValueStorage } from "@planny/core/platform";
import type { CalendarEvent, ISODate, Transaction } from "@planny/core/types";

const SETTINGS_KEY = "planny_payment_inbox_settings_v1";
const ITEMS_KEY = "planny_payment_inbox_items_v1";

export interface PaymentInboxSnapshot {
  settings: PaymentInboxSettings;
  items: PendingPaymentItem[];
}

export interface IngestContext {
  today: ISODate;
  existingTransactions: readonly Pick<Transaction, "date" | "merchant" | "amount">[];
  events: readonly Pick<CalendarEvent, "id" | "title" | "startDate" | "endDate" | "location">[];
}

export interface PaymentInboxStore {
  getSnapshot(): PaymentInboxSnapshot;
  subscribe(listener: () => void): () => void;
  setEnabled(enabled: boolean): void;
  toggleApp(appId: string): void;
  ingest(notification: RawPaymentNotification, ctx: IngestContext): IngestNotificationResult;
  removeItem(id: string): void;
  removeItems(ids: readonly string[]): void;
  clearItems(): void;
}

const VALID_APP_IDS = new Set<string>(DEFAULT_ENABLED_PAYMENT_APP_IDS);

function readSettings(storage: KeyValueStorage): PaymentInboxSettings {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_PAYMENT_INBOX_SETTINGS, enabledAppIds: [...DEFAULT_ENABLED_PAYMENT_APP_IDS] };
    const parsed = JSON.parse(raw) as Partial<PaymentInboxSettings>;
    const enabled = Boolean(parsed.enabled);
    const enabledAppIds = Array.isArray(parsed.enabledAppIds)
      ? parsed.enabledAppIds.filter((id): id is string => typeof id === "string" && VALID_APP_IDS.has(id))
      : [...DEFAULT_ENABLED_PAYMENT_APP_IDS];
    return { enabled, enabledAppIds };
  } catch {
    return { ...DEFAULT_PAYMENT_INBOX_SETTINGS, enabledAppIds: [...DEFAULT_ENABLED_PAYMENT_APP_IDS] };
  }
}

function readItems(storage: KeyValueStorage): PendingPaymentItem[] {
  try {
    const raw = storage.getItem(ITEMS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingPaymentItem =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as PendingPaymentItem).id === "string" &&
        typeof (item as PendingPaymentItem).merchant === "string" &&
        typeof (item as PendingPaymentItem).amount === "number",
    );
  } catch {
    return [];
  }
}

export function createPaymentInboxStore(storage: KeyValueStorage): PaymentInboxStore {
  let snapshot: PaymentInboxSnapshot = {
    settings: readSettings(storage),
    items: readItems(storage),
  };
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const persistSettings = (next: PaymentInboxSettings) => {
    snapshot = { ...snapshot, settings: next };
    try {
      storage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // 기기 저장 공간 오류 시에도 메모리 상태는 유지한다
    }
    emit();
  };

  const persistItems = (next: PendingPaymentItem[]) => {
    snapshot = { ...snapshot, items: next };
    try {
      storage.setItem(ITEMS_KEY, JSON.stringify(next));
    } catch {
      // 기기 저장 공간 오류 시에도 메모리 상태는 유지한다
    }
    emit();
  };

  return {
    getSnapshot: () => snapshot,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setEnabled(enabled) {
      if (snapshot.settings.enabled === enabled) return;
      persistSettings({ ...snapshot.settings, enabled });
    },

    toggleApp(appId) {
      if (!VALID_APP_IDS.has(appId)) return;
      const exists = snapshot.settings.enabledAppIds.includes(appId);
      const enabledAppIds = exists
        ? snapshot.settings.enabledAppIds.filter((id) => id !== appId)
        : [...snapshot.settings.enabledAppIds, appId];
      persistSettings({ ...snapshot.settings, enabledAppIds });
    },

    ingest(notification, ctx) {
      const result = ingestPaymentNotification(notification, {
        settings: snapshot.settings,
        pendingItems: snapshot.items,
        existingTransactions: ctx.existingTransactions,
        events: ctx.events,
        today: ctx.today,
      });
      if (result.kind === "added" || result.kind === "cancelled") {
        persistItems(result.items);
      }
      return result;
    },

    removeItem(id) {
      const next = snapshot.items.filter((item) => item.id !== id);
      if (next.length !== snapshot.items.length) persistItems(next);
    },

    removeItems(ids) {
      const removeSet = new Set(ids);
      const next = snapshot.items.filter((item) => !removeSet.has(item.id));
      if (next.length !== snapshot.items.length) persistItems(next);
    },

    clearItems() {
      if (snapshot.items.length > 0) persistItems([]);
    },
  };
}

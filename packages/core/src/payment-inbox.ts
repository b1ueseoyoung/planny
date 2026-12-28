// 안드로이드 결제 알림 자동 기록의 순수 코어 로직.
// - Google Play 정책 준수를 위해 문자(SMS)·메신저 앱은 제외하고 카드·페이 앱 allowlist만 허용한다.
// - 기기 내부에서만 파싱하며, 카드 앱 + 페이 앱 동시 알림 중복 제거와 결제 취소 알림 매칭·제거를 처리한다.

import { matchEventForExpense, parseExpenseText } from "./expense-paste";
import type { CalendarEvent, Category, ISODate, Transaction } from "./types";

export interface PaymentAppEntry {
  id: string;
  label: string;
  packages: readonly string[];
}

/**
 * 허용된 카드·페이 앱 목록 (문자·메신저 앱 제외).
 * 앱 설정 화면의 선택 목록과 Android NotificationListenerService 필터가 같은 목록을 공유한다.
 */
export const PAYMENT_APP_ALLOWLIST: readonly PaymentAppEntry[] = [
  { id: "shinhan", label: "신한 SOL페이", packages: ["com.shcard.smartpay"] },
  { id: "hyundai", label: "현대카드", packages: ["com.hyundaicard.appcard"] },
  { id: "samsungcard", label: "삼성카드·모니모", packages: ["kr.co.samsungcard.mpocket", "net.ib.android.smcard"] },
  { id: "kbpay", label: "KB Pay", packages: ["com.kbcard.cxh.appcard"] },
  { id: "lotte", label: "디지로카(롯데)", packages: ["com.lcacApp"] },
  { id: "hana", label: "하나페이", packages: ["com.hanaskcard.paycla", "com.hanaskcard.rocomo.potal"] },
  { id: "woori", label: "우리WON카드", packages: ["com.wooricard.smartapp"] },
  { id: "nhpay", label: "NH pay", packages: ["nh.smart.card"] },
  { id: "samsungpay", label: "삼성 월렛", packages: ["com.samsung.android.spay"] },
  { id: "kakaopay", label: "카카오페이", packages: ["com.kakaopay.app"] },
  { id: "naverpay", label: "네이버페이", packages: ["com.naverfin.payapp"] },
  { id: "toss", label: "토스", packages: ["viva.republica.toss"] },
  { id: "payco", label: "페이코", packages: ["com.nhnent.payapp"] },
] as const;

export const DEFAULT_ENABLED_PAYMENT_APP_IDS: readonly string[] = PAYMENT_APP_ALLOWLIST.map((app) => app.id);

export const ALL_ALLOWED_PAYMENT_PACKAGES: readonly string[] = PAYMENT_APP_ALLOWLIST.flatMap((app) => app.packages);

export interface RawPaymentNotification {
  id?: string;
  packageName: string;
  title: string;
  text: string;
  /** 알림 수신 시각 (epoch ms) */
  postedAt: number;
}

export interface PendingPaymentItem {
  id: string;
  packageName: string;
  appId: string;
  appLabel: string;
  postedAt: number;
  date: ISODate;
  merchant: string;
  amount: number;
  category: Category;
  eventId?: string;
  eventTitle?: string;
}

export interface PaymentInboxSettings {
  enabled: boolean;
  enabledAppIds: string[];
}

export const DEFAULT_PAYMENT_INBOX_SETTINGS: PaymentInboxSettings = {
  enabled: false,
  enabledAppIds: [...DEFAULT_ENABLED_PAYMENT_APP_IDS],
};

export interface IngestNotificationOptions {
  settings: PaymentInboxSettings;
  pendingItems: readonly PendingPaymentItem[];
  existingTransactions: readonly Pick<Transaction, "date" | "merchant" | "amount">[];
  events: readonly Pick<CalendarEvent, "id" | "title" | "startDate" | "endDate" | "location">[];
  today: ISODate;
  /** 카드 앱과 페이 앱 동시 알림을 같은 결제로 묶을 최대 시차 (기본 3분) */
  duplicateWindowMs?: number;
  /** 새 대기 항목 ID 생성기 (테스트에서 결정적으로 주입 가능) */
  createId?: () => string;
}

export type IngestNotificationResult =
  | { kind: "added"; item: PendingPaymentItem; items: PendingPaymentItem[] }
  | { kind: "cancelled"; removedId: string; merchant: string; amount: number; items: PendingPaymentItem[] }
  | { kind: "duplicate"; reason: "pending" | "saved"; items: PendingPaymentItem[] }
  | {
      kind: "ignored";
      reason: "disabled" | "app_not_allowed" | "unparsed" | "cancel_unmatched";
      items: PendingPaymentItem[];
    };

const MAX_PENDING_ITEMS = 50;
const DEFAULT_DUPLICATE_WINDOW_MS = 3 * 60 * 1000;
const CANCEL_MATCH_WINDOW_MS = 24 * 60 * 60 * 1000;
const CANCEL_NOTICE_PATTERN = /승인\s*취소|결제\s*취소|매입\s*취소|취소\s*승인|취소|환불|결제\s*거절|승인\s*거절/;

export function findPaymentAppByPackage(packageName: string): PaymentAppEntry | null {
  const clean = packageName.trim();
  if (!clean) return null;
  return PAYMENT_APP_ALLOWLIST.find((entry) => entry.packages.includes(clean)) ?? null;
}

export function packagesForEnabledApps(enabledAppIds: readonly string[]): string[] {
  const allowed = new Set(enabledAppIds);
  return PAYMENT_APP_ALLOWLIST.filter((entry) => allowed.has(entry.id)).flatMap((entry) => entry.packages);
}

/**
 * 카드 앱과 페이 앱의 상호명 표기 차이를 흡수하기 위한 정규화 키.
 * 예: "(주)스타벅스 강남점" / "스타벅스강남" → "스타벅스강남"
 */
export function normalizeMerchantKey(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/\(주\)|주식회사|㈜/g, "")
    .replace(/지점$|점$/g, "")
    .replace(/[^0-9a-z가-힣]/g, "");
}

export function merchantsLikelySame(a: string, b: string): boolean {
  const ka = normalizeMerchantKey(a);
  const kb = normalizeMerchantKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const shorter = ka.length <= kb.length ? ka : kb;
  const longer = ka.length <= kb.length ? kb : ka;
  return shorter.length >= 2 && longer.includes(shorter);
}

function parseCancelledPayload(
  combinedText: string,
  today: ISODate,
): { amount: number; merchant: string; date: ISODate } | null {
  const stripped = combinedText
    .replace(/승인\s*취소|결제\s*취소|매입\s*취소|취소\s*승인|결제\s*거절|승인\s*거절|취소|환불/g, " 승인 ")
    .trim();
  const parsed = parseExpenseText(stripped, today, []);
  const first = parsed.items[0];
  if (!first) return null;
  return { amount: first.amount, merchant: first.merchant, date: first.date };
}

function buildCombinedText(notification: RawPaymentNotification): string {
  const title = notification.title.trim();
  const text = notification.text.trim();
  if (title && text) {
    return text.includes(title) ? text : `${title}\n${text}`;
  }
  return title || text;
}

/**
 * 안드로이드 결제 알림 1건을 대기함에 반영한다.
 * - 허용 목록에 없는 앱(문자·메신저 포함)은 무시
 * - 취소·환불 알림이면 대기함의 동일 결제 항목을 자동으로 찾아 제거
 * - 3분 이내 동일 금액·상호 대기 항목이나 같은 날 이미 저장된 거래는 중복으로 건너뜀
 */
export function ingestPaymentNotification(
  notification: RawPaymentNotification,
  options: IngestNotificationOptions,
): IngestNotificationResult {
  const current = [...options.pendingItems];
  if (!options.settings.enabled) {
    return { kind: "ignored", reason: "disabled", items: current };
  }

  const app = findPaymentAppByPackage(notification.packageName);
  if (!app || !options.settings.enabledAppIds.includes(app.id)) {
    return { kind: "ignored", reason: "app_not_allowed", items: current };
  }

  const combined = buildCombinedText(notification);
  if (!combined) {
    return { kind: "ignored", reason: "unparsed", items: current };
  }

  const postedAt = Number.isFinite(notification.postedAt) ? notification.postedAt : Date.now();

  // 1) 취소·환불 알림 처리: 대기함에 같은 금액·상호 항목이 있으면 바로 제거한다
  if (CANCEL_NOTICE_PATTERN.test(combined)) {
    const cancelled = parseCancelledPayload(combined, options.today);
    if (!cancelled) {
      return { kind: "ignored", reason: "cancel_unmatched", items: current };
    }
    const matchIndex = current.findIndex(
      (item) =>
        item.amount === cancelled.amount &&
        Math.abs(postedAt - item.postedAt) <= CANCEL_MATCH_WINDOW_MS &&
        merchantsLikelySame(item.merchant, cancelled.merchant),
    );
    if (matchIndex < 0) {
      return { kind: "ignored", reason: "cancel_unmatched", items: current };
    }
    const [removed] = current.splice(matchIndex, 1);
    return {
      kind: "cancelled",
      removedId: removed.id,
      merchant: removed.merchant,
      amount: removed.amount,
      items: current,
    };
  }

  // 2) 일반 결제 승인 알림 파싱
  const parsed = parseExpenseText(combined, options.today, options.events);
  const first = parsed.items[0];
  if (!first) {
    return { kind: "ignored", reason: "unparsed", items: current };
  }

  // 3) 대기함 중복 감지 (예: 삼성 월렛 + 신한카드 앱이 같은 결제를 몇 초 차이로 각각 알림)
  const dupWindow = options.duplicateWindowMs ?? DEFAULT_DUPLICATE_WINDOW_MS;
  const dupInPending = current.some(
    (item) =>
      item.amount === first.amount &&
      Math.abs(postedAt - item.postedAt) <= dupWindow &&
      merchantsLikelySame(item.merchant, first.merchant),
  );
  if (dupInPending) {
    return { kind: "duplicate", reason: "pending", items: current };
  }

  // 4) 같은 날 이미 저장된 거래와 중복 감지
  const dupInSaved = options.existingTransactions.some(
    (tx) => tx.date === first.date && tx.amount === first.amount && merchantsLikelySame(tx.merchant, first.merchant),
  );
  if (dupInSaved) {
    return { kind: "duplicate", reason: "saved", items: current };
  }

  const matched =
    first.eventId && first.eventTitle
      ? { eventId: first.eventId, eventTitle: first.eventTitle }
      : matchEventForExpense(first.date, first.merchant, options.events);

  const id =
    options.createId?.() ??
    notification.id ??
    `pay_${postedAt}_${Math.random().toString(36).slice(2, 8)}`;

  const nextItem: PendingPaymentItem = {
    id,
    packageName: notification.packageName,
    appId: app.id,
    appLabel: app.label,
    postedAt,
    date: first.date,
    merchant: first.merchant,
    amount: first.amount,
    category: first.category,
    ...(matched ? { eventId: matched.eventId, eventTitle: matched.eventTitle } : {}),
  };

  const nextItems = [nextItem, ...current].slice(0, MAX_PENDING_ITEMS);
  return { kind: "added", item: nextItem, items: nextItems };
}

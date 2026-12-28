import assert from "node:assert/strict";
import test from "node:test";
import {
  ALL_ALLOWED_PAYMENT_PACKAGES,
  DEFAULT_ENABLED_PAYMENT_APP_IDS,
  ingestPaymentNotification,
  merchantsLikelySame,
  normalizeMerchantKey,
  PAYMENT_APP_ALLOWLIST,
} from "../packages/core/src/payment-inbox";

const TODAY = "2026-12-27";

test("결제 알림 allowlist는 카드·페이 앱만 포함하고 문자(SMS)·메신저 앱은 제외해요", () => {
  assert.ok(PAYMENT_APP_ALLOWLIST.length >= 10);
  const blocked = [
    "com.samsung.android.messaging",
    "com.google.android.apps.messaging",
    "com.android.mms",
    "com.kakao.talk",
  ];
  for (const pkg of blocked) {
    assert.equal(ALL_ALLOWED_PAYMENT_PACKAGES.includes(pkg), false, `${pkg}는 allowlist에 들어가면 안 돼요`);
  }

  const res = ingestPaymentNotification(
    {
      packageName: "com.samsung.android.messaging",
      title: "신한카드",
      text: "12/27 15,800원 스타벅스 강남점",
      postedAt: 1_700_000_000_000,
    },
    {
      settings: { enabled: true, enabledAppIds: [...DEFAULT_ENABLED_PAYMENT_APP_IDS] },
      pendingItems: [],
      existingTransactions: [],
      events: [],
      today: TODAY,
    },
  );
  assert.equal(res.kind, "ignored");
  if (res.kind === "ignored") assert.equal(res.reason, "app_not_allowed");
});

test("카드 앱 승인 알림을 파싱해 일정에 연결하고, 같은 결제의 페이 앱 중복 알림은 3분 창 안에서 걸러내요", () => {
  assert.equal(normalizeMerchantKey("(주)스타벅스 강남점"), "스타벅스강남");
  assert.equal(merchantsLikelySame("스타벅스 강남점", "스타벅스강남"), true);

  const settings = { enabled: true, enabledAppIds: [...DEFAULT_ENABLED_PAYMENT_APP_IDS] };
  const events = [
    {
      id: "ev_gangnam",
      title: "강남역 친구 약속",
      startDate: TODAY,
      endDate: TODAY,
      location: "강남",
    },
  ];
  const t0 = 1_700_000_000_000;

  // 1) 신한 SOL페이 승인 알림 → 대기함에 추가 + 강남역 일정 자동 매칭
  const first = ingestPaymentNotification(
    {
      packageName: "com.shcard.smartpay",
      title: "신한 SOL페이 승인",
      text: "12/27 15,800원 일시불 스타벅스 강남점",
      postedAt: t0,
    },
    {
      settings,
      pendingItems: [],
      existingTransactions: [],
      events,
      today: TODAY,
      createId: () => "pay_1",
    },
  );
  assert.equal(first.kind, "added");
  if (first.kind !== "added") return;
  assert.equal(first.item.appLabel, "신한 SOL페이");
  assert.equal(first.item.amount, 15_800);
  assert.equal(first.item.category, "cafe");
  assert.equal(first.item.eventId, "ev_gangnam");

  // 2) 10초 뒤 삼성 월렛에서 같은 결제가 또 알림 → 중복 억제
  const dup = ingestPaymentNotification(
    {
      packageName: "com.samsung.android.spay",
      title: "삼성 월렛",
      text: "12/27 15,800원 스타벅스강남",
      postedAt: t0 + 10_000,
    },
    {
      settings,
      pendingItems: first.items,
      existingTransactions: [],
      events,
      today: TODAY,
    },
  );
  assert.equal(dup.kind, "duplicate");
  if (dup.kind === "duplicate") assert.equal(dup.reason, "pending");
  assert.equal(dup.items.length, 1);

  // 3) 이미 저장된 거래와 같은 날·금액·상호 알림 → 중복 억제
  const dupSaved = ingestPaymentNotification(
    {
      packageName: "com.hyundaicard.appcard",
      title: "현대카드 승인",
      text: "12/27 9,500원 메가커피",
      postedAt: t0 + 20_000,
    },
    {
      settings,
      pendingItems: [],
      existingTransactions: [{ date: TODAY, merchant: "메가커피 역삼점", amount: 9_500 }],
      events: [],
      today: TODAY,
    },
  );
  assert.equal(dupSaved.kind, "duplicate");
  if (dupSaved.kind === "duplicate") assert.equal(dupSaved.reason, "saved");
});

test("승인 취소·환불 알림이 오면 대기함의 같은 결제 항목을 자동으로 찾아 제거해요", () => {
  const settings = { enabled: true, enabledAppIds: [...DEFAULT_ENABLED_PAYMENT_APP_IDS] };
  const t0 = 1_700_000_000_000;

  const added = ingestPaymentNotification(
    {
      packageName: "com.shcard.smartpay",
      title: "신한 SOL페이 승인",
      text: "12/27 32,000원 성수 파스타",
      postedAt: t0,
    },
    {
      settings,
      pendingItems: [],
      existingTransactions: [],
      events: [],
      today: TODAY,
      createId: () => "pay_pasta",
    },
  );
  assert.equal(added.kind, "added");
  assert.equal(added.items.length, 1);

  const cancelled = ingestPaymentNotification(
    {
      packageName: "com.shcard.smartpay",
      title: "신한 SOL페이 승인취소",
      text: "12/27 승인취소 32,000원 성수 파스타",
      postedAt: t0 + 60_000,
    },
    {
      settings,
      pendingItems: added.items,
      existingTransactions: [],
      events: [],
      today: TODAY,
    },
  );
  assert.equal(cancelled.kind, "cancelled");
  if (cancelled.kind === "cancelled") {
    assert.equal(cancelled.removedId, "pay_pasta");
    assert.equal(cancelled.amount, 32_000);
  }
  assert.equal(cancelled.items.length, 0);
});

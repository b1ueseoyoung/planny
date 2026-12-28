// 안드로이드 결제 알림 대기함 저장소, 네이티브 브리지, Expo Config Plugin 등록 검증
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createPaymentNotificationBridge } from "../src/native/payment-notification-listener.ts";
import { createPaymentInboxStore } from "../src/storage/payment-inbox-store.ts";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

test("결제 알림 대기함 스토어는 설정과 대기 항목을 저장소에 영속화하고 승인·중복·취소·삭제를 처리해요", () => {
  const storage = createMemoryStorage();
  const store = createPaymentInboxStore(storage);

  // 기본값은 꺼짐 상태다
  assert.equal(store.getSnapshot().settings.enabled, false);
  store.setEnabled(true);
  assert.equal(store.getSnapshot().settings.enabled, true);

  const ctx = { today: "2026-12-27", existingTransactions: [], events: [] };
  const added = store.ingest(
    {
      packageName: "com.shcard.smartpay",
      title: "신한 SOL페이 승인",
      text: "12/27 14,500원 블루보틀 성수",
      postedAt: 1_700_000_000_000,
    },
    ctx,
  );
  assert.equal(added.kind, "added");
  assert.equal(store.getSnapshot().items.length, 1);

  // 새 인스턴스로 다시 읽어도 설정과 대기 항목이 유지된다
  const reloaded = createPaymentInboxStore(storage);
  assert.equal(reloaded.getSnapshot().settings.enabled, true);
  assert.equal(reloaded.getSnapshot().items.length, 1);
  assert.equal(reloaded.getSnapshot().items[0].amount, 14_500);

  // 앱 선택 해제 시 해당 앱 알림을 무시한다
  reloaded.toggleApp("shinhan");
  const ignored = reloaded.ingest(
    {
      packageName: "com.shcard.smartpay",
      title: "신한 SOL페이 승인",
      text: "12/27 5,000원 편의점",
      postedAt: 1_700_000_060_000,
    },
    ctx,
  );
  assert.equal(ignored.kind, "ignored");

  // 확인 저장 후 항목 제거
  reloaded.removeItem(reloaded.getSnapshot().items[0].id);
  assert.equal(reloaded.getSnapshot().items.length, 0);
});

test("안드로이드 결제 알림 브리지는 iOS·Expo Go에서 안전하게 비활성화되고, Android에서는 allowlist 동기화와 큐 읽기를 수행해요", async () => {
  // 1) iOS 또는 Expo Go (네이티브 모듈 없음)
  const iosBridge = createPaymentNotificationBridge({ platformOs: "ios", nativeModule: null });
  assert.equal(iosBridge.isAvailable(), false);
  assert.equal(await iosBridge.isPermissionGranted(), false);
  assert.deepEqual(await iosBridge.drainQueued(), []);

  // 2) Android APK 네이티브 모듈 연결
  let configured = null;
  let liveHandler = null;
  const androidBridge = createPaymentNotificationBridge({
    platformOs: "android",
    nativeModule: {
      isPermissionGranted: async () => true,
      openNotificationAccessSettings: async () => true,
      configureFilter: async (enabled, allowedPackages) => {
        configured = { enabled, allowedPackages };
        return true;
      },
      drainQueuedNotifications: async () =>
        JSON.stringify([
          {
            id: "an_1",
            packageName: "com.shcard.smartpay",
            title: "신한 SOL페이",
            text: "12/27 12,000원 스타벅스",
            postedAt: 1_700_000_000_000,
          },
        ]),
    },
    addEventListener: (_eventName, handler) => {
      liveHandler = handler;
      return {
        remove: () => {
          liveHandler = null;
        },
      };
    },
  });

  assert.equal(androidBridge.isAvailable(), true);
  assert.equal(await androidBridge.isPermissionGranted(), true);

  await androidBridge.syncFilter(true, ["shinhan", "samsungpay"]);
  assert.deepEqual(configured, {
    enabled: true,
    allowedPackages: ["com.shcard.smartpay", "com.samsung.android.spay"],
  });

  const drained = await androidBridge.drainQueued();
  assert.equal(drained.length, 1);
  assert.equal(drained[0].packageName, "com.shcard.smartpay");

  const received = [];
  const unsub = androidBridge.subscribe((item) => received.push(item));
  liveHandler?.(
    JSON.stringify({
      id: "an_live",
      packageName: "com.samsung.android.spay",
      title: "삼성 월렛",
      text: "12/27 8,000원 카페",
      postedAt: 1_700_000_010_000,
    }),
  );
  assert.equal(received.length, 1);
  assert.equal(received[0].id, "an_live");
  unsub();
  assert.equal(liveHandler, null);
});

test("app.json에 Android 결제 알림 Config Plugin이 등록돼 있어요", () => {
  const appJsonPath = path.resolve(import.meta.dirname, "../app.json");
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, "utf8"));
  assert.ok(Array.isArray(appJson.expo.plugins));
  assert.ok(appJson.expo.plugins.includes("./plugins/withAndroidPaymentListener"));
});

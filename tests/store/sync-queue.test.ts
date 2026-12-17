// 이슈 #74: 오프라인 변경 재전송 큐, 임시 id 항목별 동기화, 프로필 동시 수정 병합, 자정·포그라운드 날짜 갱신 테스트
import assert from "node:assert/strict";
import test from "node:test";
import type { AppPlatform, PlannyApi } from "@planny/core/platform";
import {
  enqueueSyncOp,
  nextMidnightDelayMs,
  parseSyncQueue,
  rewriteTempIdInQueue,
} from "@planny/core/sync-queue";
import { deferred, EVENT_ID, mount, mountLoggedIn, mountPlatform, NO_PREFS, prediction, serverData, USER } from "./harness";

const newTx = { date: "2026-12-16", amount: 8_000, category: "meal" as const, merchant: "오프라인 국밥" };

test("오프라인에서 못 보낸 변경은 기기에 저장되고, 앱을 다시 켜도 서버 데이터로 덮어쓰지 않고 먼저 재전송해요", async () => {
  // 1) 오프라인(네트워크 오류) 상태에서 지출 추가 → 큐에 저장
  const first = await mountLoggedIn({ "POST /api/transactions": "network-error" });
  const offlineTx = await first.run((s) => s.addTransaction(newTx));
  assert.equal(first.store.auth.pendingSyncCount, 1);
  const persistedData = first.read("data");
  const persistedQueue = first.read("queue");
  assert.ok(Array.isArray(persistedQueue) && persistedQueue.length === 1);
  await first.unmount();

  // 2) 여전히 오프라인인 상태로 앱을 다시 켜면 서버 데이터로 덮어쓰지 않고 기기 기록을 지킨다
  const stillOffline = await mount({
    stored: { data: persistedData, queue: persistedQueue },
    routes: {
      "GET /api/auth/session": { body: { serverConfigured: true, authenticated: true, user: USER } },
      "POST /api/transactions": "network-error",
    },
  });
  assert.equal(stillOffline.calls.some((c) => c.key === "GET /api/app-data"), false);
  assert.equal(stillOffline.store.data.transactions.at(-1)?.id, offlineTx.id);
  assert.equal(stillOffline.store.auth.pendingSyncCount, 1);
  await stillOffline.unmount();

  // 3) 연결이 돌아온 상태로 앱을 다시 켜면 대기열을 먼저 1번만 보내고, 그다음 서버 데이터를 불러온다
  const createdId = "55555555-5555-4555-8555-555555555555";
  const mergedServerData = {
    ...serverData,
    transactions: [...serverData.transactions, { ...newTx, id: createdId }],
  };
  const backOnline = await mount({
    stored: { data: persistedData, queue: persistedQueue },
    routes: {
      "GET /api/auth/session": { body: { serverConfigured: true, authenticated: true, user: USER } },
      "POST /api/transactions": (body) => ({ status: 201, body: { ...(body as object), id: createdId } }),
      "GET /api/app-data": { body: mergedServerData },
    },
  });
  const callKeys = backOnline.calls.map((c) => c.key);
  assert.deepEqual(callKeys, [
    "GET /api/auth/session",
    "POST /api/transactions",
    "GET /api/app-data",
    "GET /api/me/preferences",
  ]);
  assert.equal(backOnline.store.auth.pendingSyncCount, 0);
  assert.equal(backOnline.store.auth.syncError, null);
  assert.equal(backOnline.store.data.transactions.filter((t) => t.merchant === "오프라인 국밥").length, 1);
  await backOnline.unmount();
});

test("추가 요청이 진행 중일 때 바로 수정해도 전체 올리기나 중복 생성 없이 순서대로 반영해요", async () => {
  const createdId = "66666666-6666-4666-8666-666666666666";
  const createGate = deferred<void>();
  const app = await mountLoggedIn({
    "POST /api/events": async (body) => {
      await createGate.promise;
      return { status: 201, body: { ...(body as object), id: createdId } };
    },
    [`PUT /api/events/${createdId}`]: { status: 204 },
  });

  const tempEvent = await app.run((s) => s.addEvent(prediction, "mock"));
  // POST가 아직 끝나기 전에 제목 수정
  await app.run((s) => s.updateEvent(tempEvent.id, { title: "수정한 저녁 모임" }));
  // 수정 직후 PUT /api/app-data는 나가지 않아야 한다
  assert.equal(app.calls.some((c) => c.key === "PUT /api/app-data"), false);

  await app.run(() => createGate.resolve(), 20);
  const sent = app.take();
  assert.deepEqual(
    sent.map((c) => c.key),
    ["POST /api/events", `PUT /api/events/${createdId}`],
  );
  assert.equal((sent[1].body as { title: string }).title, "수정한 저녁 모임");
  assert.equal(app.store.data.events.filter((e) => e.id === createdId).length, 1);
  await app.unmount();
});

test("서버에 아직 안 올라간 임시 일정을 지우면 대기열에서 생성 요청 자체를 취소해요", async () => {
  const app = await mountLoggedIn({ "POST /api/events": "network-error" });
  const tempEvent = await app.run((s) => s.addEvent(prediction, "mock"));
  assert.equal(app.store.auth.pendingSyncCount, 1);
  app.take();

  await app.run((s) => s.removeEvent(tempEvent.id));
  assert.equal(app.store.auth.pendingSyncCount, 0);
  assert.deepEqual(app.take(), []);
  await app.unmount();
});

test("이름과 예산을 0.35초 안에 연달아 바꿔도 둘 다 PATCH /api/me로 함께 보내요", async () => {
  const app = await mountLoggedIn();
  await app.run((s) => {
    s.setUserName("새서영");
    s.setBudget(1_500_000);
  }, 420);
  const calls = app.take();
  assert.deepEqual(calls, [{ key: "PATCH /api/me", body: { userName: "새서영", budget: 1_500_000 } }]);
  await app.unmount();
});

test("화면이 다시 보일 때와 자정을 넘길 때 오늘 날짜(today)를 갱신하고 못 보낸 변경도 재전송해요", async () => {
  // 2026-12-16 23:59:59.930 (자정까지 70ms 남음)
  let currentTime = new Date(2026, 11, 16, 23, 59, 59, 930);
  let foregroundListener: (() => void) | null = null;
  let postAttempts = 0;
  const saved = new Map<string, string>();
  const api = {
    getSession: async () => ({ serverConfigured: true, confirmed: true, authenticated: true, user: USER }),
    getAppData: async () => ({ ok: true as const, data: serverData }),
    getPreferences: async () => ({ ok: true as const, data: NO_PREFS }),
    createTransaction: async (tx: typeof newTx) => {
      postAttempts++;
      if (postAttempts === 1) return { ok: false as const, reason: "network" as const };
      return { ok: true as const, data: { ...tx, id: "77777777-7777-4777-8777-777777777777" } };
    },
  } as unknown as PlannyApi;

  const platform: AppPlatform = {
    storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) },
    api,
    confirm: async () => true,
    randomUUID: () => "88888888-0000-4000-8000-000000000000",
    now: () => currentTime,
    subscribeForeground: (listener) => {
      foregroundListener = listener;
      return () => {
        foregroundListener = null;
      };
    },
  };

  const app = await mountPlatform(platform);
  assert.equal(app.store.today, "2026-12-16");

  // 1) 오프라인 저장 실패 → 대기열 1건
  await app.run((s) => s.addTransaction(newTx));
  assert.equal(app.store.auth.pendingSyncCount, 1);

  // 2) 자정 타이머로 2026-12-17로 자동 전환
  currentTime = new Date(2026, 11, 17, 0, 0, 1);
  await app.run(() => undefined, 160);
  assert.equal(app.store.today, "2026-12-17");

  // 3) 다음 날 포그라운드 복귀 → 날짜 2026-12-18 갱신 + 보류된 변경 자동 재전송
  currentTime = new Date(2026, 11, 18, 9, 0, 0);
  await app.run(() => {
    foregroundListener?.();
  }, 20);
  assert.equal(app.store.today, "2026-12-18");
  assert.equal(postAttempts, 2);
  assert.equal(app.store.auth.pendingSyncCount, 0);
  await app.unmount();
});

test("sync-queue 순수 함수가 임시 id 치환·대기열 병합·깨진 저장소 복구·자정 대기를 정확히 처리한다", () => {
  const q1 = enqueueSyncOp([], {
    kind: "create-event",
    tempId: "evt_1",
    event: { title: "초기", startDate: "2026-12-20", endDate: "2026-12-20", eventType: "friends", location: null, people: [], prediction: null, source: null },
  });
  const q2 = enqueueSyncOp(q1, {
    kind: "create-transaction",
    tempId: "tx_1",
    tx: { date: "2026-12-20", amount: 10_000, category: "meal", merchant: "식당", eventId: "evt_1" },
  });
  const rewritten = rewriteTempIdInQueue(q2, "event", "evt_1", EVENT_ID);
  assert.equal((rewritten[1] as Extract<(typeof rewritten)[number], { kind: "create-transaction" }>).tx.eventId, EVENT_ID);

  assert.deepEqual(parseSyncQueue("{깨짐"), []);
  assert.equal(nextMidnightDelayMs(new Date(2026, 11, 16, 23, 59, 59, 0)), 1_050);
});

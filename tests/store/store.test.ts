// store.tsx가 무엇을 저장하고 어떤 요청을 보내는지 고정한다. 저장소나 통신 구현을 바꿔도 이 동작은 같아야 한다.
import assert from "node:assert/strict";
import test from "node:test";
import type { AppPlatform, PlannyApi } from "@planny/core/platform";
import { deferred, EVENT_ID, localData, mount, mountLoggedIn, mountPlatform, NO_PREFS, prediction, serverData, TX_ID, USER } from "./harness";

const keys = (calls: { key: string }[]) => calls.map((c) => c.key);
const newTx = { date: "2026-12-16", amount: 8_000, category: "meal" as const, merchant: "국밥집" };

// ── 기기 저장 ──

test("처음 방문하면 샘플 데이터로 시작하고 처음 안내를 보여줘요", async () => {
  const app = await mount();
  assert.ok(app.store.data.transactions.length > 0);
  assert.equal(app.store.onboarded, false);
  assert.deepEqual(app.read("data"), JSON.parse(JSON.stringify(app.store.data)));
  assert.equal(app.read("onboarded"), 0);
  assert.deepEqual(keys(app.calls), ["GET /api/auth/session"]);
  await app.unmount();
});

test("저장된 데이터를 불러오고, 기존 사용자는 처음 안내를 건너뛰어요", async () => {
  const fixed = [{ id: "fix_1", name: "월세", amount: 1, day: 1, category: "etc" }];
  const app = await mount({
    stored: { data: localData, fixed, goals: { "2026-12": { meal: 0.2 } }, budgets: { "2026-12": 10 }, excluded: ["meal"] },
  });
  assert.deepEqual(app.store.data, localData);
  assert.deepEqual(app.store.fixedExpenses, fixed);
  assert.deepEqual(app.store.savedGoals, { "2026-12": { meal: 0.2 } });
  assert.deepEqual(app.store.monthlyBudgets, { "2026-12": 10 });
  assert.deepEqual(app.store.excludedCategories, ["meal"]);
  assert.equal(app.store.onboarded, true);
  await app.unmount();
});

test("저장된 값이 깨졌으면 기본값으로 시작해요", async () => {
  const app = await mount({ stored: { data: "{깨짐", fixed: "{}", goals: "1", budgets: "{깨짐", excluded: "{}" } });
  assert.ok(app.store.data.transactions.length > 0);
  assert.deepEqual(app.store.fixedExpenses, []);
  assert.deepEqual(app.store.savedGoals, {});
  assert.deepEqual(app.store.monthlyBudgets, {});
  assert.deepEqual(app.store.excludedCategories, []);
  await app.unmount();
});

test("저장소를 못 쓰는 환경에서도 화면은 동작해요", async () => {
  const app = await mount({ brokenStorage: true });
  assert.equal(app.store.onboarded, true);
  const before = app.store.data.transactions.length;
  await app.run((s) => s.addTransaction(newTx));
  assert.equal(app.store.data.transactions.length, before + 1);
  await app.unmount();
});

test("로그인하지 않았으면 기기에만 저장하고 서버에 보내지 않아요", async () => {
  const app = await mount({ stored: { data: localData } });
  app.take();
  const tx = await app.run((s) => s.addTransaction(newTx));
  assert.match(tx.id, /^tx_[0-9a-f]{8}$/);
  const event = await app.run((s) => s.addEvent(prediction, "mock"));
  assert.match(event.id, /^evt_[0-9a-f]{8}$/);
  const fixed = await app.run((s) => s.addFixedExpense({ name: "월세", amount: 1, day: 1, category: "etc" } as never));
  assert.match(fixed.id, /^fix_[0-9a-f]{8}$/);
  await app.run((s) => s.setBudget(1), 450);
  assert.deepEqual(app.calls, []);
  assert.deepEqual(app.read("data"), JSON.parse(JSON.stringify(app.store.data)));
  assert.deepEqual(app.read("fixed"), [fixed]);
  await app.unmount();
});

// ── 시작할 때 ──

test("로그인돼 있으면 시작할 때 서버 데이터로 바꿔요", async () => {
  const prefs = { fixedExpenses: [], monthlyBudgets: { "2026-12": 3 }, savedGoals: {}, excludedCategories: ["cafe"] };
  const app = await mount({
    stored: { data: localData },
    routes: {
      "GET /api/auth/session": { body: { serverConfigured: true, authenticated: true, user: USER } },
      "GET /api/me/preferences": { body: prefs },
    },
  });
  assert.deepEqual(keys(app.calls), ["GET /api/auth/session", "GET /api/app-data", "GET /api/me/preferences"]);
  assert.deepEqual(app.store.data, serverData);
  assert.deepEqual(app.store.monthlyBudgets, { "2026-12": 3 });
  assert.deepEqual(app.store.excludedCategories, ["cafe"]);
  assert.equal(app.store.auth.authenticated, true);
  assert.deepEqual(app.store.auth.user, USER);
  assert.equal(app.store.auth.loading, false);
  await app.unmount();
});

test("보조 설정만 못 불러오면 앱 데이터는 바꾸고 보조 설정은 그대로 둬요", async () => {
  for (const reply of ["network-error", { status: 500 }] as const) {
    const app = await mount({
      stored: { data: localData, excluded: ["meal"] },
      routes: {
        "GET /api/auth/session": { body: { serverConfigured: true, authenticated: true, user: USER } },
        "GET /api/me/preferences": reply,
      },
    });
    assert.deepEqual(app.store.data, serverData);
    assert.deepEqual(app.store.excludedCategories, ["meal"]);
    assert.equal(app.store.auth.syncError, null);
    await app.unmount();
  }
});

test("서버 데이터를 못 불러오면 기기 데이터를 지키고 이유를 알려요", async () => {
  const cases = [
    ["GET /api/app-data", { status: 500, body: { detail: "서버 점검 중" } }, "서버 점검 중"],
    ["GET /api/app-data", { status: 500 }, "서버 데이터를 불러오지 못했어요."],
    ["GET /api/app-data", "network-error", "서버와 연결하지 못했어요."],
    ["GET /api/app-data", "bad-body", "서버와 연결하지 못했어요."],
    ["GET /api/me/preferences", "bad-body", "서버와 연결하지 못했어요."],
  ] as const;
  for (const [route, reply, message] of cases) {
    const app = await mount({
      stored: { data: localData },
      routes: { "GET /api/auth/session": { body: { serverConfigured: true, authenticated: true, user: USER } }, [route]: reply },
    });
    assert.deepEqual(app.store.data, localData);
    assert.equal(app.store.auth.syncError, message);
    await app.unmount();
  }
});

test("세션 확인이 실패하면 로그아웃으로 보지 않고 안내만 해요", async () => {
  const app = await mount({
    stored: { data: localData },
    routes: { "GET /api/auth/session": { status: 503, body: { serverConfigured: true, authenticated: false, user: null } } },
  });
  assert.equal(app.store.auth.serverConfigured, true);
  assert.match(app.store.auth.syncError ?? "", /로그인 상태를 확인하지 못했어요/);
  assert.deepEqual(app.store.data, localData);
  await app.unmount();

  for (const reply of ["network-error", "bad-body"] as const) {
    const offline = await mount({ stored: { data: localData }, routes: { "GET /api/auth/session": reply } });
    assert.equal(offline.store.auth.serverConfigured, false);
    assert.equal(offline.store.auth.syncError, null);
    assert.equal(offline.store.auth.loading, false);
    await offline.unmount();
  }
});

// ── 로그인과 가입 ──

test("로그인하면 서버 데이터를 불러오고, 올리기를 고르면 기기 데이터를 올려요", async () => {
  const pull = await mount({ stored: { data: localData, onboarded: "0" } });
  pull.take();
  assert.deepEqual(await pull.run((s) => s.auth.login("a@example.com", "pw", false)), { ok: true });
  assert.deepEqual(keys(pull.calls), ["POST /api/auth/login", "GET /api/app-data", "GET /api/me/preferences"]);
  assert.deepEqual(pull.calls[0].body, { email: "a@example.com", password: "pw" });
  assert.deepEqual(pull.store.data, serverData);
  assert.equal(pull.store.onboarded, true);
  await pull.unmount();

  const push = await mount({ stored: { data: localData, excluded: ["meal"] } });
  push.take();
  await push.run((s) => s.auth.login("a@example.com", "pw", true));
  assert.deepEqual(push.take(), [
    { key: "POST /api/auth/login", body: { email: "a@example.com", password: "pw" } },
    { key: "PUT /api/app-data", body: localData },
    { key: "PUT /api/me/preferences", body: { ...NO_PREFS, excludedCategories: ["meal"] } },
  ]);
  await push.unmount();
});

test("가입하면 입력한 이름으로 기기 데이터를 올려요", async () => {
  const app = await mount({ stored: { data: localData } });
  app.take();
  await app.run((s) => s.auth.signup("a@example.com", "pw", " 새이름 ", true));
  const calls = app.take();
  assert.deepEqual(keys(calls), ["POST /api/auth/signup", "PUT /api/app-data", "PUT /api/me/preferences"]);
  assert.deepEqual(calls[0].body, { email: "a@example.com", password: "pw", userName: "새이름" });
  assert.deepEqual(calls[1].body, { ...localData, userName: "새이름" });
  await app.unmount();
});

test("로그인과 가입이 실패하면 서버가 준 이유를 보여주고 데이터는 그대로예요", async () => {
  const app = await mount({
    stored: { data: localData },
    routes: {
      "POST /api/auth/login": { status: 401, body: { detail: "비밀번호가 달라요" } },
      "POST /api/auth/signup": { status: 400, body: { detail: "x", errors: [{ field: "email", message: "이메일 형식이 아니에요" }] } },
    },
  });
  assert.deepEqual(await app.run((s) => s.auth.login("a", "b", false)), { ok: false, error: "비밀번호가 달라요" });
  assert.deepEqual(await app.run((s) => s.auth.signup("a", "b", "", false)), { ok: false, error: "이메일 형식이 아니에요" });
  app.routes["POST /api/auth/login"] = "network-error";
  app.routes["POST /api/auth/signup"] = { status: 500 };
  assert.deepEqual(await app.run((s) => s.auth.login("a", "b", false)), { ok: false, error: "서버에 연결할 수 없어요." });
  assert.deepEqual(await app.run((s) => s.auth.signup("a", "b", "", false)), { ok: false, error: "회원가입에 실패했어요." });
  assert.equal(app.store.auth.authenticated, false);
  assert.deepEqual(app.store.data, localData);
  await app.unmount();
});

// ── 기록 추가, 수정, 삭제 ──

test("지출을 추가하면 서버에 보내고 임시 id를 서버 id로 바꿔요", async () => {
  const id = "33333333-3333-4333-8333-333333333333";
  const app = await mountLoggedIn({ "POST /api/transactions": (body) => ({ status: 201, body: { ...(body as object), id } }) });
  await app.run((s) => s.addTransaction({ ...newTx, eventId: "evt_temp" }));
  assert.deepEqual(app.take(), [{ key: "POST /api/transactions", body: { ...newTx, eventId: null } }]);
  assert.equal(app.store.data.transactions.at(-1)?.id, id);
  await app.run((s) => s.addTransaction({ ...newTx, eventId: EVENT_ID }));
  assert.deepEqual(app.take()[0].body, { ...newTx, eventId: EVENT_ID });
  await app.unmount();
});

test("일정을 추가하면 연결된 지출의 일정 id도 서버 id로 바꿔요", async () => {
  const id = "44444444-4444-4444-8444-444444444444";
  const reply = deferred<void>();
  const app = await mountLoggedIn({
    "POST /api/events": async (body) => {
      await reply.promise;
      return { status: 201, body: { ...(body as object), id } };
    },
    "POST /api/transactions": { status: 500 },
  });
  const event = await app.run((s) => s.addEvent(prediction, "mock"));
  await app.run((s) => s.addTransaction({ ...newTx, eventId: event.id }));
  await app.run(() => reply.resolve());
  assert.deepEqual(app.take()[0].body, {
    title: "저녁 모임", startDate: "2026-12-19", endDate: "2026-12-19", eventType: "friends",
    location: "성수", people: ["민지"], prediction, source: "mock",
  });
  assert.equal(app.store.data.events.at(-1)?.id, id);
  assert.equal(app.store.data.transactions.at(-1)?.eventId, id);
  await app.unmount();
});

test("서버에 저장돼 id가 바뀐 일정도 처음 받은 임시 id로 찾아요", async () => {
  const id = "55555555-5555-4555-8555-555555555555";
  const reply = deferred<void>();
  const app = await mountLoggedIn({
    "POST /api/events": async (body) => {
      await reply.promise;
      return { status: 201, body: { ...(body as object), id } };
    },
  });
  const event = await app.run((s) => s.addEvent(prediction, "mock"));
  assert.equal(app.store.findEvent(event.id)?.id, event.id);
  await app.run(() => reply.resolve());
  assert.equal(app.store.findEvent(event.id)?.id, id);
  assert.equal(app.store.findEvent(id)?.id, id);

  await app.run((s) => s.removeEvent(id));
  assert.equal(app.store.findEvent(event.id), undefined);
  assert.equal(app.store.findEvent("evt_unknown"), undefined);
  await app.unmount();
});

test("저장에 실패해도 기기의 기록은 남고 이유를 알려요", async () => {
  const cases = [
    [{ status: 400, body: { detail: "금액이 커요" } }, "금액이 커요"],
    [{ status: 500 }, "지출을 서버에 저장하지 못했어요."],
    ["network-error", "지출을 서버에 저장하지 못했어요."],
    ["bad-body", "지출을 서버에 저장하지 못했어요."],
  ] as const;
  for (const [reply, message] of cases) {
    const app = await mountLoggedIn({ "POST /api/transactions": reply });
    const tx = await app.run((s) => s.addTransaction(newTx));
    assert.equal(app.store.data.transactions.at(-1)?.id, tx.id);
    assert.equal(app.store.auth.syncError, message);
    await app.unmount();
  }
});

test("서버에 있는 기록을 고치면 그 기록만 보내요", async () => {
  const app = await mountLoggedIn({
    [`PUT /api/transactions/${TX_ID}`]: { status: 204 },
    [`PUT /api/events/${EVENT_ID}`]: { status: 500 },
  });
  await app.run((s) => s.updateTransaction(TX_ID, { amount: 9 }));
  assert.deepEqual(app.take(), [
    {
      key: `PUT /api/transactions/${TX_ID}`,
      body: { date: "2026-12-10", amount: 9, category: "meal", merchant: "서버 식당", eventId: EVENT_ID },
    },
  ]);
  assert.equal(app.store.auth.syncError, null);
  await app.run((s) => s.updateEvent(EVENT_ID, { title: "바뀜" }));
  assert.equal((app.take()[0]?.body as { title: string })?.title, "바뀜");
  assert.equal(app.store.data.events[0].title, "바뀜");
  assert.equal(app.store.auth.syncError, "일정 수정이 서버에 반영되지 않았어요.");
  await app.unmount();
});

test("응답을 기다리는 중에 연달아 고쳐도 빠짐없이 보내요", async () => {
  const app = await mountLoggedIn({ [`PUT /api/transactions/${TX_ID}`]: { status: 204 } });
  await app.run((s) => {
    s.updateTransaction(TX_ID, { amount: 1 });
    s.updateTransaction(TX_ID, { merchant: "둘째" });
  });
  await app.run((s) => s.updateTransaction(TX_ID, { amount: 3 }));
  const bodies = app.take().map((c) => c.body as { amount: number; merchant: string });
  assert.deepEqual(bodies.map((b) => [b.amount, b.merchant]), [[1, "서버 식당"], [1, "둘째"], [3, "둘째"]]);
  await app.unmount();
});

test("아직 서버 id가 없는 기록을 고치면 전체 교체 대신 최신 내용으로 그 기록만 다시 보내요", async () => {
  const createdId = "33333333-3333-4333-8333-333333333333";
  const app = await mountLoggedIn({ "POST /api/transactions": { status: 500 }, "POST /api/events": { status: 500 } });
  const tx = await app.run((s) => s.addTransaction(newTx));
  app.take();
  app.routes["POST /api/transactions"] = (body) => ({ status: 201, body: { ...(body as object), id: createdId } });
  await app.run((s) => s.updateTransaction(tx.id, { amount: 9 }));
  const [call] = app.take();
  assert.equal(call?.key, "POST /api/transactions");
  assert.equal((call.body as { amount: number }).amount, 9);
  assert.equal(app.store.data.transactions.at(-1)?.id, createdId);
  assert.equal(app.store.data.transactions.at(-1)?.amount, 9);
  await app.unmount();
});

test("삭제는 서버에 이미 없어도(404) 성공으로 봐요", async () => {
  const app = await mountLoggedIn({
    [`DELETE /api/transactions/${TX_ID}`]: { status: 404 },
    [`DELETE /api/events/${EVENT_ID}`]: { status: 500 },
  });
  await app.run((s) => s.removeEvent(EVENT_ID));
  assert.equal(app.store.auth.syncError, "일정 삭제가 서버에 반영되지 않았어요.");
  assert.equal(app.store.data.transactions[0].eventId, undefined);
  await app.run((s) => s.removeTransaction(TX_ID));
  assert.equal(app.store.auth.syncError, null);
  assert.deepEqual(app.store.data.transactions, []);
  assert.deepEqual(keys(app.take()), [`DELETE /api/events/${EVENT_ID}`, `DELETE /api/transactions/${TX_ID}`]);
  await app.unmount();
});

test("가져오기, 전체 바꾸기, 새로 시작은 전체 데이터를 올려요", async () => {
  const app = await mountLoggedIn();
  assert.equal(await app.run((s) => s.importTransactions([])), 0);
  assert.deepEqual(app.take(), []);
  assert.equal(await app.run((s) => s.importTransactions([newTx, newTx])), 2);
  assert.deepEqual(keys(app.take()), ["PUT /api/app-data"]);
  await app.run((s) => s.replaceAppData(localData));
  assert.deepEqual(app.take(), [{ key: "PUT /api/app-data", body: localData }]);
  await app.run((s) => s.startFresh());
  assert.deepEqual(app.take(), [
    { key: "PUT /api/app-data", body: { userName: "기기", budget: 500_000, transactions: [], events: [] } },
    { key: "PUT /api/me/preferences", body: NO_PREFS },
  ]);
  await app.run((s) => s.resetToMock());
  const mockCalls = app.take();
  assert.deepEqual(keys(mockCalls), ["PUT /api/app-data", "PUT /api/me/preferences"]);
  assert.ok((mockCalls[0].body as typeof serverData).transactions.length > 0);
  await app.unmount();
});

// ── 모아서 보내는 설정 ──

test("예산과 보조 설정은 잠시 모았다가 마지막 값만 보내요", async () => {
  const app = await mountLoggedIn();
  await app.run((s) => { s.setBudget(1); s.setBudget(2); }, 20);
  assert.deepEqual(app.calls, []);
  await app.run(() => undefined, 400);
  assert.deepEqual(app.take(), [{ key: "PATCH /api/me", body: { budget: 2 } }]);
  assert.deepEqual(app.store.auth.user, USER);
  await app.run((s) => s.setMonthBudget("2026-12", 5.6));
  await app.run((s) => s.toggleExcludedCategory("meal"), 450);
  assert.deepEqual(app.take(), [
    { key: "PUT /api/me/preferences", body: { ...NO_PREFS, monthlyBudgets: { "2026-12": 6 }, excludedCategories: ["meal"] } },
  ]);
  app.routes["PUT /api/me/preferences"] = { status: 500 };
  await app.run((s) => s.saveMonthGoal("2026-12", { meal: 0.3, cafe: 0 }), 450);
  assert.deepEqual((app.take()[0].body as typeof NO_PREFS).savedGoals, { "2026-12": { meal: 0.3 } });
  assert.equal(app.store.auth.syncError, "보조 설정을 서버에 저장하지 못했어요.");
  await app.unmount();
});

// ── 로그아웃과 탈퇴 ──

test("로그아웃하면 모아 둔 저장을 먼저 보내고 기기 데이터를 비워요", async () => {
  const app = await mountLoggedIn();
  await app.run((s) => { s.setBudget(3); s.toggleExcludedCategory("meal"); });
  assert.deepEqual(await app.run((s) => s.auth.logout(), 450), { ok: true });
  assert.deepEqual(keys(app.take()), ["PATCH /api/me", "PUT /api/me/preferences", "POST /api/auth/logout"]);
  assert.deepEqual(app.confirms, []);
  assert.deepEqual(app.read("data"), { userName: "나", budget: 1_200_000, transactions: [], events: [] });
  assert.deepEqual(app.read("excluded"), []);
  assert.equal(app.store.onboarded, false);
  assert.equal(app.store.auth.authenticated, false);
  assert.equal(app.store.auth.user, null);
  await app.unmount();
});

test("저장 못 한 변경이 있으면 묻고, 취소하면 로그아웃하지 않아요", async () => {
  const app = await mountLoggedIn({ "POST /api/transactions": "network-error" });
  await app.run((s) => s.addTransaction(newTx));
  app.take();
  app.confirmAnswer.value = false;
  assert.deepEqual(await app.run((s) => s.auth.logout()), { ok: false, error: "로그아웃을 취소했어요." });
  assert.equal(app.confirms.length, 1);
  assert.deepEqual(app.calls, []);
  assert.equal(app.store.auth.authenticated, true);
  app.confirmAnswer.value = true;
  assert.deepEqual(await app.run((s) => s.auth.logout()), { ok: true });
  await app.unmount();
});

test("저장 요청이 아직 끝나지 않았을 때도 로그아웃 전에 물어요", async () => {
  const reply = deferred<void>();
  const app = await mountLoggedIn({ "POST /api/transactions": async () => { await reply.promise; return { status: 500 }; } });
  await app.run((s) => s.addTransaction(newTx));
  app.confirmAnswer.value = false;
  await app.run((s) => s.auth.logout());
  assert.equal(app.confirms.length, 1);
  await app.run(() => reply.resolve());
  await app.unmount();
});

test("로그아웃 요청이 실패하면 아무것도 지우지 않아요", async () => {
  for (const reply of ["network-error", { status: 500 }] as const) {
    const app = await mountLoggedIn({ "POST /api/auth/logout": reply });
    const result = await app.run((s) => s.auth.logout());
    assert.equal(result.ok, false);
    assert.equal(app.store.auth.authenticated, true);
    assert.deepEqual(app.store.data, serverData);
    await app.unmount();
  }
});

test("로그아웃한 뒤 늦게 온 서버 데이터는 버려요", async () => {
  const reply = deferred<void>();
  const app = await mountLoggedIn();
  app.routes["GET /api/app-data"] = async () => { await reply.promise; return { body: serverData }; };
  let pulled: unknown;
  await app.run((s) => { void s.auth.pullFromServer().then((r) => { pulled = r; }); });
  await app.run((s) => s.auth.logout());
  await app.run(() => reply.resolve());
  assert.deepEqual(pulled, { ok: false, error: "로그아웃돼서 서버 데이터를 불러오지 않았어요." });
  assert.deepEqual(app.store.data.transactions, []);
  await app.unmount();
});

test("탈퇴하면 로그인만 끝내고 기기 데이터는 남겨요", async () => {
  const app = await mountLoggedIn();
  assert.deepEqual(await app.run((s) => s.auth.deleteAccount()), { ok: true });
  assert.deepEqual(keys(app.take()), ["DELETE /api/me"]);
  assert.equal(app.store.auth.authenticated, false);
  assert.deepEqual(app.store.data, serverData);
  await app.unmount();
});

test("비밀번호를 바꿔도 이 기기의 로그인과 데이터는 그대로예요", async () => {
  const app = await mountLoggedIn();
  assert.deepEqual(await app.run((s) => s.auth.changePassword("old password", "new password")), { ok: true });
  assert.deepEqual(app.take(), [
    { key: "PUT /api/me/password", body: { currentPassword: "old password", newPassword: "new password" } },
  ]);
  assert.equal(app.store.auth.authenticated, true);
  assert.deepEqual(app.store.data, serverData);
  await app.unmount();
});

test("비밀번호를 바꾸지 못하면 서버가 준 이유를 알리고, 응답을 못 받으면 이미 바뀌었을 수 있다고 알려요", async () => {
  const app = await mountLoggedIn();
  const wrong = "지금 비밀번호가 맞지 않습니다.";
  app.routes["PUT /api/me/password"] = {
    status: 400,
    body: { detail: "입력값을 확인해 주세요.", errors: [{ field: "currentPassword", message: wrong }] },
  };
  assert.deepEqual(await app.run((s) => s.auth.changePassword("wrong", "new password")), { ok: false, error: wrong });

  app.routes["PUT /api/me/password"] = "network-error";
  const lost = await app.run((s) => s.auth.changePassword("old password", "new password"));
  assert.equal(lost.ok, false);
  assert.match(lost.error ?? "", /이미 바뀌었다면 새 비밀번호로 로그인/);
  assert.equal(app.store.auth.authenticated, true);
  await app.unmount();
});

// ── 다른 실행 환경 ──

test("브라우저 기능 없이 만든 구현을 끼워도 저장, 통신, 확인창이 그쪽으로 가요", async () => {
  const saved = new Map<string, string>([["calendar-ai:data:v1", JSON.stringify(localData)]]);
  const sent: unknown[] = [];
  const asked: string[] = [];
  const api = {
    getSession: async () => ({ serverConfigured: true, confirmed: true, authenticated: true, user: USER }),
    getAppData: async () => ({ ok: true, data: serverData }),
    getPreferences: async () => ({ ok: true, data: NO_PREFS }),
    createTransaction: async (tx: unknown) => {
      sent.push(tx);
      return { ok: false, reason: "network" };
    },
  } as unknown as PlannyApi;
  const platform: AppPlatform = {
    storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, value) },
    api,
    confirm: async (message) => {
      asked.push(message);
      return false;
    },
    randomUUID: () => "abcdef12-0000-4000-8000-000000000000",
  };
  const app = await mountPlatform(platform);
  const tx = await app.run((s) => s.addTransaction(newTx));
  assert.equal(tx.id, "tx_abcdef12");
  assert.deepEqual(sent, [newTx]);
  assert.equal(JSON.parse(saved.get("calendar-ai:data:v1")!).transactions.at(-1).id, "tx_abcdef12");
  assert.equal(app.store.auth.syncError, "지출을 서버에 저장하지 못했어요.");
  assert.deepEqual(await app.run((s) => s.auth.logout()), { ok: false, error: "로그아웃을 취소했어요." });
  assert.equal(asked.length, 1);
  await app.unmount();
});

// ── 온보딩 데이터 보호 & 하루 생활비 시작값 ──

test("온보딩을 다시 열어도 닫기·기준 업데이트는 기존 지출과 일정을 지우지 않아요", async () => {
  const app = await mount({ stored: { data: localData, onboarded: 1 } });
  await app.run((s) => s.reopenOnboarding());
  assert.equal(app.store.onboarded, false);
  assert.equal(app.store.onboardingReopened, true);

  // 닫기를 누르면 아무것도 바꾸지 않고 닫힌다
  await app.run((s) => s.dismissOnboarding());
  assert.equal(app.store.onboarded, true);
  assert.equal(app.store.onboardingReopened, false);
  assert.deepEqual(app.store.data, localData);

  // 다시 열어서 mode: "update"로 예산·시작값만 바꿔도 기존 거래는 그대로 남는다
  await app.run((s) => s.reopenOnboarding());
  await app.run((s) =>
    s.completeOnboarding({
      mode: "update",
      userName: "서영",
      budget: 1_500_000,
      dailyBaseline: { meal: 13_000, transport: 4_000 },
    }),
  );
  assert.equal(app.store.onboarded, true);
  assert.equal(app.store.onboardingReopened, false);
  assert.equal(app.store.data.userName, "서영");
  assert.equal(app.store.data.budget, 1_500_000);
  assert.deepEqual(app.store.data.transactions, localData.transactions);
  assert.deepEqual(app.store.dailyBaseline, { meal: 13_000, transport: 4_000 });
  assert.deepEqual(app.read("baseline"), { meal: 13_000, transport: 4_000 });
  await app.unmount();
});

test("로그인 상태에서 fresh 온보딩을 호출해도 서버와 기존 기록을 빈 데이터로 덮어쓰지 않아요", async () => {
  const app = await mountLoggedIn();
  app.take();

  await app.run((s) => s.reopenOnboarding());
  await app.run(
    (s) =>
      s.completeOnboarding({
        mode: "fresh",
        userName: "새이름",
        budget: 1_400_000,
        dailyBaseline: { meal: 13_000, cafe: 4_500 },
      }),
    450,
  );

  // 기존 서버 거래·일정은 그대로 유지되고, PUT /api/app-data(전체 덮어쓰기)는 절대 호출되지 않는다
  assert.deepEqual(app.store.data.transactions, serverData.transactions);
  assert.deepEqual(app.store.data.events, serverData.events);
  assert.equal(app.store.data.userName, "새이름");
  assert.equal(app.store.data.budget, 1_400_000);
  assert.deepEqual(app.store.dailyBaseline, { meal: 13_000, cafe: 4_500 });

  const sentKeys = keys(app.calls);
  assert.equal(sentKeys.includes("PUT /api/app-data"), false);
  assert.equal(sentKeys.includes("PATCH /api/me"), true);
  assert.equal(sentKeys.includes("PUT /api/me/preferences"), true);
  const prefCall = app.calls.find((c) => c.key === "PUT /api/me/preferences");
  assert.deepEqual((prefCall?.body as { dailyBaseline?: unknown })?.dailyBaseline, {
    meal: 13_000,
    cafe: 4_500,
  });
  await app.unmount();
});

test("비로그인 첫 방문에서 fresh 온보딩을 마치면 dailyBaseline과 첫 약속이 함께 저장돼요", async () => {
  const app = await mount();
  await app.run((s) =>
    s.completeOnboarding({
      mode: "fresh",
      userName: "서영",
      budget: 1_200_000,
      dailyBaseline: { meal: 13_000, transport: 4_000 },
      firstEvent: { prediction, source: "mock" },
    }),
  );
  assert.equal(app.store.onboarded, true);
  assert.equal(app.store.data.transactions.length, 0);
  assert.equal(app.store.data.events.length, 1);
  assert.equal(app.store.data.events[0].title, prediction.title);
  assert.deepEqual(app.store.dailyBaseline, { meal: 13_000, transport: 4_000 });
  assert.deepEqual(app.read("baseline"), { meal: 13_000, transport: 4_000 });
  await app.unmount();
});

test("로그인 시 서버 preferences의 dailyBaseline을 불러오고 변경하면 서버에 동기화해요", async () => {
  const prefs = {
    fixedExpenses: [],
    monthlyBudgets: {},
    savedGoals: {},
    excludedCategories: [],
    dailyBaseline: { meal: 13_000, delivery: 5_500 },
  };
  const app = await mount({
    stored: { data: localData },
    routes: {
      "GET /api/auth/session": { body: { serverConfigured: true, authenticated: true, user: USER } },
      "GET /api/me/preferences": { body: prefs },
    },
  });
  assert.deepEqual(app.store.dailyBaseline, { meal: 13_000, delivery: 5_500 });
  app.take();

  await app.run((s) => s.setDailyBaseline({ meal: 21_000, transport: 10_000 }), 450);
  assert.deepEqual(app.store.dailyBaseline, { meal: 21_000, transport: 10_000 });
  const prefCall = app.calls.find((c) => c.key === "PUT /api/me/preferences");
  assert.deepEqual((prefCall?.body as { dailyBaseline?: unknown })?.dailyBaseline, {
    meal: 21_000,
    transport: 10_000,
  });
  await app.unmount();
});


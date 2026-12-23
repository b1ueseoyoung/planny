import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmptyPreferences,
  createSignedOutData,
  hasUnsavedChanges,
  resolveUploadLocal,
} from "@planny/core/session-reset";

test("로그아웃 뒤 앱 데이터는 거래와 일정이 비고 이름은 '나', 예산은 기본값이에요", () => {
  assert.deepEqual(createSignedOutData(), { userName: "나", budget: 1_200_000, transactions: [], events: [] });
});

test("로그아웃 초기값은 호출할 때마다 새 객체라 앞 계정 데이터와 섞이지 않아요", () => {
  const a = createSignedOutData();
  a.transactions.push({ id: "x", date: "2026-01-01", amount: 1, category: "meal", merchant: "m" });
  assert.equal(createSignedOutData().transactions.length, 0);
  assert.notEqual(createEmptyPreferences(), createEmptyPreferences());
});

test("로그아웃 뒤 보조 설정은 고정 지출, 월별 목표, 월별 예산, 제외 카테고리, 하루 생활비 시작값이 모두 비어요", () => {
  assert.deepEqual(createEmptyPreferences(), {
    fixedExpenses: [],
    monthlyBudgets: {},
    savedGoals: {},
    excludedCategories: [],
    dailyBaseline: {},
  });
});

test("서버로 올리기 기본값은 로그인에서 꺼지고 가입에서 켜져요", () => {
  assert.equal(resolveUploadLocal(null, "login"), false);
  assert.equal(resolveUploadLocal(null, "signup"), true);
});

test("사용자가 직접 바꾼 값은 탭을 바꿔도 그대로 따라요", () => {
  assert.equal(resolveUploadLocal(true, "login"), true);
  assert.equal(resolveUploadLocal(false, "signup"), false);
});

test("저장 오류, 예약 저장 실패, 진행 중인 요청이 없으면 로그아웃 전에 묻지 않아요", () => {
  assert.equal(hasUnsavedChanges({ syncError: null, flushFailed: false, inFlight: 0 }), false);
});

test("저장 오류, 예약 저장 실패, 진행 중인 요청 중 하나라도 있으면 로그아웃 전에 물어요", () => {
  assert.equal(hasUnsavedChanges({ syncError: "실패", flushFailed: false, inFlight: 0 }), true);
  assert.equal(hasUnsavedChanges({ syncError: null, flushFailed: true, inFlight: 0 }), true);
  assert.equal(hasUnsavedChanges({ syncError: null, flushFailed: false, inFlight: 1 }), true);
});

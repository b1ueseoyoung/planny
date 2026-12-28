// 답이 오지 않는 요청을 끊고, 끊긴 요청을 다시 보낼 수 있는 실패로 돌려주는지 검증한다
import assert from "node:assert/strict";
import test from "node:test";
import { isRetryableSyncFailure } from "@planny/core/sync-queue";
import {
  LONG_REQUEST_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  requestTimeoutMs,
  withTimeout,
} from "../src/api/fetch-with-timeout.ts";
import { createMobileApi } from "../src/api/mobile-api.ts";

/** 답을 주지 않다가, 끊으면 그때 실패하는 서버 */
const silentServer = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")));
  });

const tokenStore = {
  read: async () => ({ accessToken: "access", refreshToken: "refresh" }),
  save: async () => undefined,
  clear: async () => undefined,
};

test("서버가 답하지 않으면 예산 저장을 끊고, 대기열에 남겨 다시 보낼 수 있는 실패로 알려요", async () => {
  const api = createMobileApi({
    baseUrl: "https://api.planny.test",
    tokenStore,
    fetchImpl: withTimeout(silentServer, () => 20),
  });
  const result = await api.updateProfile({ budget: 1_500_000 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "network");
  assert.equal(isRetryableSyncFailure(result), true);
});

test("응답 머리만 오고 본문이 멈춰도 끊어요", async () => {
  const stalledBody = async (_url, init) =>
    new Response(
      new ReadableStream({
        start(controller) {
          init.signal.addEventListener("abort", () => controller.error(new Error("aborted")));
        },
      }),
    );
  await assert.rejects(withTimeout(stalledBody, () => 20)("https://api.planny.test/api/v1/me"));
});

test("제때 온 응답은 상태와 본문을 그대로 돌려줘요", async () => {
  const send = withTimeout(async (url) =>
    url.endsWith("/empty") ? new Response(null, { status: 204 }) : Response.json({ budget: 1 }, { status: 201 }),
  );
  const created = await send("https://api.planny.test/api/v1/events");
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { budget: 1 });
  assert.equal((await send("https://api.planny.test/empty")).status, 204);
});

test("기록 전체와 AI 요청은 더 오래 기다리고, 토큰 갱신은 서버의 재시도 유예 시간(30초) 안에 끝내요", () => {
  assert.equal(requestTimeoutMs("https://api.planny.test/api/v1/app-data"), LONG_REQUEST_TIMEOUT_MS);
  assert.equal(requestTimeoutMs("https://planny.test/api/predict"), LONG_REQUEST_TIMEOUT_MS);
  assert.equal(requestTimeoutMs("https://planny.test/api/parse-expense"), LONG_REQUEST_TIMEOUT_MS);
  assert.equal(requestTimeoutMs("https://planny.test/api/parse-receipt"), LONG_REQUEST_TIMEOUT_MS);
  assert.equal(requestTimeoutMs("https://planny.test/api/chat"), LONG_REQUEST_TIMEOUT_MS);
  assert.equal(requestTimeoutMs("https://planny.test/api/insights/summary"), LONG_REQUEST_TIMEOUT_MS);
  assert.equal(requestTimeoutMs("https://api.planny.test/api/v1/me"), REQUEST_TIMEOUT_MS);
  assert.ok(requestTimeoutMs("https://api.planny.test/api/v1/auth/refresh") < 30_000);
});

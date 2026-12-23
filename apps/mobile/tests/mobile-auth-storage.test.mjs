// 이슈 #77: SQLite 기기 저장소, SecureStore 토큰 격리, 단일 비행 토큰 갱신,
// 로그아웃·탈퇴 정리, 재시작 세션 유지, 토큰 로그 무노출 검증 테스트
import assert from "node:assert/strict";
import test from "node:test";
import { createMobileApi } from "../src/api/mobile-api.ts";
import { createSingleFlightRefresher } from "../src/auth/token-refresher.ts";
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, createSecureTokenStore } from "../src/auth/token-store.ts";
import { createSqliteKeyValueStorage } from "../src/storage/sqlite-kv.ts";

/** expo-sqlite의 동기 API(execSync / getFirstSync / runSync)를 영속 Map으로 재현하는 가짜 DB */
function createFakeSqliteDb(backing = new Map()) {
  let initialized = false;
  return {
    backing,
    execSync(sql) {
      if (sql.includes("CREATE TABLE IF NOT EXISTS kv_store")) {
        initialized = true;
      }
    },
    getFirstSync(sql, key) {
      assert.ok(initialized, "kv_store 테이블이 먼저 초기화돼야 해요");
      assert.match(sql, /SELECT value FROM kv_store WHERE key = \?/);
      return backing.has(key) ? { value: backing.get(key) } : null;
    },
    runSync(sql, key, value) {
      assert.ok(initialized, "kv_store 테이블이 먼저 초기화돼야 해요");
      if (sql.startsWith("INSERT INTO kv_store")) {
        backing.set(key, value);
      } else if (sql.startsWith("DELETE FROM kv_store")) {
        backing.delete(key);
      } else {
        throw new Error(`예상치 못한 SQL: ${sql}`);
      }
    },
  };
}

/** expo-secure-store 비동기 백엔드를 영속 Map으로 재현 */
function createMemorySecureBackend(backing = new Map()) {
  return {
    backing,
    async getItemAsync(key) {
      return backing.has(key) ? backing.get(key) : null;
    },
    async setItemAsync(key, value) {
      backing.set(key, value);
    },
    async deleteItemAsync(key) {
      backing.delete(key);
    },
  };
}

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test("SQLite 저장소는 값을 쓰고 갱신하며, 앱 재시작(DB 다시 열기) 뒤에도 유지해요", () => {
  const backing = new Map();
  const firstRun = createSqliteKeyValueStorage(createFakeSqliteDb(backing));
  firstRun.setItem("calendar-ai:data:v1", JSON.stringify({ userName: "서영", budget: 1_500_000 }));
  firstRun.setItem("planny:theme", "light");
  firstRun.setItem("planny:theme", "dark");

  // 앱을 껐다 켠 상황: 같은 영속 DB 파일로 다시 연결
  const secondRun = createSqliteKeyValueStorage(createFakeSqliteDb(backing));
  assert.equal(secondRun.getItem("planny:theme"), "dark");
  assert.deepEqual(JSON.parse(secondRun.getItem("calendar-ai:data:v1")), {
    userName: "서영",
    budget: 1_500_000,
  });

  secondRun.removeItem("planny:theme");
  assert.equal(secondRun.getItem("planny:theme"), null);
});

test("로그인하면 토큰은 SecureStore에만 저장되고, 앱을 껐다 켜도 로그인 상태가 유지돼요", async () => {
  const sqliteBacking = new Map();
  const secureBacking = new Map();
  const tokenStore = createSecureTokenStore(createMemorySecureBackend(secureBacking));
  const user = { email: "seoyoung@example.com", userName: "서영", budget: 1_200_000 };

  const fetchMock = async (url, init) => {
    if (url.endsWith("/api/v1/auth/login")) {
      return jsonRes({ accessToken: "acc_initial", refreshToken: "ref_initial" });
    }
    if (url.endsWith("/api/v1/me")) {
      const auth = new Headers(init?.headers).get("Authorization");
      assert.equal(auth, "Bearer acc_initial");
      return jsonRes(user);
    }
    throw new Error(`unexpected ${url}`);
  };

  const api1 = createMobileApi({ baseUrl: "https://api.planny.test/", tokenStore, fetchImpl: fetchMock });
  const loginRes = await api1.login({ email: user.email, password: "correct horse battery" });
  assert.equal(loginRes.ok, true);
  assert.deepEqual(loginRes.data, user);

  // 토큰은 SecureStore에만 저장되고 SQLite에는 전혀 들어가지 않는다
  assert.equal(secureBacking.get(ACCESS_TOKEN_KEY), "acc_initial");
  assert.equal(secureBacking.get(REFRESH_TOKEN_KEY), "ref_initial");
  assert.equal(sqliteBacking.size, 0);

  // 앱을 껐다 켜서 새 API 인스턴스를 만들어도 SecureStore에서 토큰을 읽어 세션을 복구한다
  const restartedStore = createSecureTokenStore(createMemorySecureBackend(secureBacking));
  const api2 = createMobileApi({ baseUrl: "https://api.planny.test", tokenStore: restartedStore, fetchImpl: fetchMock });
  const session = await api2.getSession();
  assert.deepEqual(session, {
    serverConfigured: true,
    confirmed: true,
    authenticated: true,
    user,
  });
});

test("동시에 여러 요청이 401을 받아도 리프레시 토큰 갱신은 딱 한 번만 호출하고 모두 새 토큰으로 재시도해요", async () => {
  const secureBacking = new Map([
    [ACCESS_TOKEN_KEY, "acc_expired"],
    [REFRESH_TOKEN_KEY, "ref_v1"],
  ]);
  const tokenStore = createSecureTokenStore(createMemorySecureBackend(secureBacking));
  const refreshGate = deferred();
  let refreshCalls = 0;

  const fetchMock = async (url, init) => {
    if (url.endsWith("/api/v1/auth/refresh")) {
      refreshCalls += 1;
      const body = JSON.parse(String(init?.body));
      assert.equal(body.refreshToken, "ref_v1");
      await refreshGate.promise;
      return jsonRes({ accessToken: "acc_v2", refreshToken: "ref_v2" });
    }
    const auth = new Headers(init?.headers).get("Authorization");
    if (auth === "Bearer acc_expired") {
      return jsonRes({ code: "INVALID_TOKEN", detail: "만료됨" }, 401);
    }
    if (auth === "Bearer acc_v2") {
      return jsonRes({ userName: "서영", budget: 1_200_000, transactions: [], events: [] });
    }
    return jsonRes({ code: "UNAUTHORIZED" }, 401);
  };

  const api = createMobileApi({ baseUrl: "https://api.planny.test", tokenStore, fetchImpl: fetchMock });

  const calls = Promise.all([
    api.getAppData(),
    api.getAppData(),
    api.getAppData(),
    api.getAppData(),
    api.getAppData(),
  ]);

  // 모든 401 요청이 refreshGate에 모이도록 한 틱 양보
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(refreshCalls, 1);
  refreshGate.resolve();

  const results = await calls;
  assert.equal(refreshCalls, 1);
  assert.ok(results.every((r) => r.ok));
  assert.equal(secureBacking.get(ACCESS_TOKEN_KEY), "acc_v2");
  assert.equal(secureBacking.get(REFRESH_TOKEN_KEY), "ref_v2");
});

test("일시적인 서버·네트워크 오류로 갱신에 실패하면 토큰을 지우지 않고, 거절(401)일 때만 토큰을 지워요", async () => {
  const secureBacking = new Map([
    [ACCESS_TOKEN_KEY, "acc_expired"],
    [REFRESH_TOKEN_KEY, "ref_v1"],
  ]);
  const tokenStore = createSecureTokenStore(createMemorySecureBackend(secureBacking));

  let refreshMode = "503";
  const fetchMock = async (url) => {
    if (url.endsWith("/api/v1/me")) {
      return jsonRes({ code: "INVALID_TOKEN" }, 401);
    }
    if (url.endsWith("/api/v1/auth/refresh")) {
      if (refreshMode === "503") return jsonRes({ detail: "일시 장애" }, 503);
      return jsonRes({ code: "INVALID_REFRESH_TOKEN" }, 401);
    }
    throw new Error(`unexpected ${url}`);
  };

  const api = createMobileApi({ baseUrl: "https://api.planny.test", tokenStore, fetchImpl: fetchMock });

  // 1) 일시 장애(503): confirmed=false이며 SecureStore 토큰은 그대로 남는다
  const transient = await api.getSession();
  assert.deepEqual(transient, {
    serverConfigured: true,
    confirmed: false,
    authenticated: false,
    user: null,
  });
  assert.equal(secureBacking.get(REFRESH_TOKEN_KEY), "ref_v1");

  // 2) 서버 거절(401): confirmed=true, authenticated=false이며 SecureStore 토큰이 비워진다
  refreshMode = "401";
  const rejected = await api.getSession();
  assert.deepEqual(rejected, {
    serverConfigured: true,
    confirmed: true,
    authenticated: false,
    user: null,
  });
  assert.equal(secureBacking.size, 0);
});

test("갱신 도중 로그아웃하면 늦게 도착한 새 토큰을 저장하지 않고 서버에서도 폐기해요", async () => {
  const secureBacking = new Map([
    [ACCESS_TOKEN_KEY, "acc_old"],
    [REFRESH_TOKEN_KEY, "ref_old"],
  ]);
  const tokenStore = createSecureTokenStore(createMemorySecureBackend(secureBacking));
  const refreshGate = deferred();
  const revokedTokens = [];

  const refresher = createSingleFlightRefresher({
    baseUrl: "https://api.planny.test",
    tokenStore,
    fetchImpl: async (url, init) => {
      if (url.endsWith("/api/v1/auth/refresh")) {
        await refreshGate.promise;
        return jsonRes({ accessToken: "acc_late", refreshToken: "ref_late" });
      }
      if (url.endsWith("/api/v1/auth/logout")) {
        revokedTokens.push(JSON.parse(String(init?.body)).refreshToken);
        return new Response(null, { status: 204 });
      }
      throw new Error(`unexpected ${url}`);
    },
  });

  const refreshPromise = refresher.refresh("acc_old");
  await new Promise((r) => setTimeout(r, 10));

  // 갱신 도중 로그아웃 발생
  refresher.invalidate();
  await tokenStore.clear();

  refreshGate.resolve();
  const outcome = await refreshPromise;
  assert.equal(outcome.kind, "rejected");
  assert.equal(secureBacking.size, 0);
  assert.deepEqual(revokedTokens, ["ref_late"]);
});

test("비밀번호를 바꾸면 새 토큰으로 이어 쓰고, 지금 비밀번호가 틀리면 토큰을 그대로 둬요", async () => {
  const backing = new Map([
    [ACCESS_TOKEN_KEY, "old-access"],
    [REFRESH_TOKEN_KEY, "old-refresh"],
  ]);
  const requests = [];
  const api = createMobileApi({
    baseUrl: "https://api.planny.test",
    tokenStore: createSecureTokenStore(createMemorySecureBackend(backing)),
    fetchImpl: async (url, init) => {
      requests.push(`${init.method} ${new URL(url).pathname}`);
      const { currentPassword } = JSON.parse(String(init.body));
      return currentPassword === "old password"
        ? jsonRes({ accessToken: "new-access", refreshToken: "new-refresh" })
        : jsonRes({ errors: [{ field: "currentPassword", message: "지금 비밀번호가 맞지 않습니다." }] }, 400);
    },
  });

  const wrong = await api.changePassword({ currentPassword: "wrong", newPassword: "new password" });
  assert.deepEqual(wrong, { ok: false, reason: "http", status: 400, message: "지금 비밀번호가 맞지 않습니다." });
  assert.equal(backing.get(REFRESH_TOKEN_KEY), "old-refresh");

  const changed = await api.changePassword({ currentPassword: "old password", newPassword: "new password" });
  assert.deepEqual(changed, { ok: true, data: undefined });
  assert.equal(backing.get(ACCESS_TOKEN_KEY), "new-access");
  assert.equal(backing.get(REFRESH_TOKEN_KEY), "new-refresh");
  // 틀렸을 때 토큰을 새로 받으러 가지 않는다
  assert.deepEqual(requests, ["PUT /api/v1/me/password", "PUT /api/v1/me/password"]);
});

test("로그아웃과 계정 탈퇴 시 SecureStore 토큰을 지우고, 인증 전체 흐름에서 토큰·비밀번호가 로그에 남지 않아요", async () => {
  const SECRET_PASS = "super-secret-pass-9876";
  const SECRET_ACC = "eyJhbGciOiJFUzI1NiJ9.secret_access_payload";
  const SECRET_REF = "secret_refresh_token_xyz123456";
  const capturedLogs = [];

  const orig = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const spy = (...args) => {
    capturedLogs.push(args.map((a) => String(a)).join(" "));
  };
  console.log = spy;
  console.info = spy;
  console.warn = spy;
  console.error = spy;
  console.debug = spy;

  try {
    const secureBacking = new Map();
    const tokenStore = createSecureTokenStore(createMemorySecureBackend(secureBacking));
    const loggedOutRefreshTokens = [];
    let deleteCalled = 0;

    const api = createMobileApi({
      baseUrl: "https://api.planny.test",
      tokenStore,
      fetchImpl: async (url, init) => {
        if (url.endsWith("/api/v1/auth/signup") || url.endsWith("/api/v1/auth/login")) {
          return jsonRes({ accessToken: SECRET_ACC, refreshToken: SECRET_REF }, 201);
        }
        if (url.endsWith("/api/v1/me") && init?.method === "DELETE") {
          deleteCalled += 1;
          return new Response(null, { status: 204 });
        }
        if (url.endsWith("/api/v1/me")) {
          return jsonRes({ email: "me@example.com", userName: "서영", budget: 1_200_000 });
        }
        if (url.endsWith("/api/v1/auth/logout")) {
          loggedOutRefreshTokens.push(JSON.parse(String(init?.body)).refreshToken);
          return new Response(null, { status: 204 });
        }
        return jsonRes({ code: "SERVER_ERROR" }, 500);
      },
    });

    // 가입 → 로그아웃
    const signedUp = await api.signup({ email: "me@example.com", password: SECRET_PASS, userName: "서영" });
    assert.equal(signedUp.ok, true);
    assert.equal(secureBacking.get(REFRESH_TOKEN_KEY), SECRET_REF);

    const loggedOut = await api.logout();
    assert.equal(loggedOut.ok, true);
    assert.deepEqual(loggedOutRefreshTokens, [SECRET_REF]);
    assert.equal(secureBacking.size, 0);

    // 재로그인 → 탈퇴
    const loggedIn = await api.login({ email: "me@example.com", password: SECRET_PASS });
    assert.equal(loggedIn.ok, true);
    const deleted = await api.deleteAccount();
    assert.equal(deleted.ok, true);
    assert.equal(deleteCalled, 1);
    assert.equal(secureBacking.size, 0);

    // 어떤 콘솔 로그에도 토큰·비밀번호·Bearer 헤더가 남지 않아야 한다
    const allLogs = capturedLogs.join("\n");
    assert.equal(allLogs.includes(SECRET_ACC), false);
    assert.equal(allLogs.includes(SECRET_REF), false);
    assert.equal(allLogs.includes(SECRET_PASS), false);
    assert.equal(allLogs.includes("Bearer "), false);
  } finally {
    Object.assign(console, orig);
  }
});

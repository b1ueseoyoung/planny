import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const ROOT = process.cwd();

function readRoot(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Next.js 운영 컨테이너 설정이 standalone 출력과 비루트 실행을 사용한다", () => {
  const nextConfig = readRoot("next.config.ts");
  assert.match(nextConfig, /output:\s*["']standalone["']/);

  const dockerfile = readRoot("Dockerfile");
  assert.match(dockerfile, /USER\s+planny/);
  assert.match(dockerfile, /\.next\/standalone/);
  assert.match(dockerfile, /HEALTHCHECK/);
  assert.match(dockerfile, /\/api\/status/);
});

test("운영 Compose는 DB·앱 포트를 외부에 열지 않고 프록시·BFF 비밀키·ARM64 빌드를 올바르게 연결한다", () => {
  const compose = readRoot("deploy/compose.prod.yaml");

  // 외부 포트는 Caddy(80, 443)만 연다
  assert.match(compose, /"80:80"/);
  assert.match(compose, /"443:443"/);
  assert.doesNotMatch(compose, /5432:5432/);
  assert.doesNotMatch(compose, /8080:8080/);
  assert.doesNotMatch(compose, /3000:3000/);

  // Spring 운영 프로필, 내부 DB 연결, BFF 비밀키 및 신뢰 프록시 대역
  assert.match(compose, /SPRING_PROFILES_ACTIVE:\s*prod/);
  assert.match(compose, /PLANNY_SERVER_URL:\s*http:\/\/server:8080/);
  assert.match(compose, /PLANNY_AUTH_RATE_LIMIT_BFF_SECRET:/);
  assert.match(compose, /PLANNY_BFF_SECRET:/);
  assert.match(compose, /PLANNY_AUTH_RATELIMIT_BFFSECRET:/);
  assert.match(compose, /PLANNY_AUTH_RATELIMIT_TRUSTEDPROXIES:/);
  assert.match(compose, /PLANNY_JWT_KEYS:/);
  assert.match(compose, /OPENAI_API_KEY:/);
  assert.match(compose, /OPENAI_MODEL:/);

  // ARM64(Oracle Cloud 등)에서 네이티브 빌드 가능하도록 server build context 포함
  assert.match(compose, /context:\s*\.\.\/server/);

  // PostgreSQL 19 공식 볼륨 경로(/var/lib/postgresql)
  assert.match(compose, /image:\s*postgres:19\.0/);
  assert.match(compose, /pgdata:\/var\/lib\/postgresql\b/);
});

test("Caddyfile이 자동 HTTPS와 위조 방지 X-Forwarded-For 헤더를 설정한다", () => {
  const caddyfile = readRoot("deploy/Caddyfile");
  assert.match(caddyfile, /\{\$WEB_DOMAIN\}/);
  assert.match(caddyfile, /\{\$API_DOMAIN\}/);
  assert.match(caddyfile, /header_up\s+X-Forwarded-For\s+\{remote_host\}/);
  assert.match(caddyfile, /header_up\s+X-Forwarded-Proto\s+\{scheme\}/);
  assert.match(caddyfile, /max_size\s+8MB/);
});

test(".gitignore가 운영 비밀 파일, DB 백업, 앱 서명 키를 차단하고 예시 파일은 허용한다", () => {
  const gitignore = readRoot(".gitignore");
  assert.match(gitignore, /^deploy\/\.env\.prod$/m);
  assert.match(gitignore, /^!deploy\/\.env\.prod\.example$/m);
  assert.match(gitignore, /^\/deploy\/backups\/$/m);
  assert.match(gitignore, /^\*\.p8$/m);
  assert.match(gitignore, /^\*\.p12$/m);
  assert.match(gitignore, /^\*\.jks$/m);
  assert.match(gitignore, /^\*\.keystore$/m);
});

test("배포·백업·복구·스모크·초기화 셸 스크립트가 문법 오류 없이 실행 가능하다", () => {
  const scripts = [
    "deploy/scripts/backup-db.sh",
    "deploy/scripts/restore-db.sh",
    "deploy/scripts/smoke-check.sh",
    "deploy/scripts/init-env.sh",
  ];

  for (const script of scripts) {
    const abs = path.join(ROOT, script);
    const stat = fs.statSync(abs);
    assert.ok((stat.mode & 0o111) !== 0, `${script}에 실행 권한(+x)이 있어야 합니다`);
    execFileSync("bash", ["-n", abs], { stdio: "pipe" });
  }
});

test("init-env.sh가 600 권한으로 비밀값을 출력하지 않고 유효한 ES256 JWKS를 생성하며 덮어쓰기를 보호한다", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "planny-init-env-"));
  const outFile = path.join(tmpDir, ".env.prod");
  const script = path.join(ROOT, "deploy/scripts/init-env.sh");
  const env = {
    ...process.env,
    WEB_DOMAIN: "https://planny.duckdns.org/",
    API_DOMAIN: "https://api-planny.duckdns.org/",
    ACME_EMAIL: "ops@planny.example",
    OPENAI_API_KEY: "sk-test-secret-never-print",
  };

  try {
    const first = execFileSync(script, ["--output", outFile], { env, encoding: "utf8" });
    assert.doesNotMatch(first, /sk-test-secret-never-print/);
    assert.doesNotMatch(first, /PLANNY_JWT_KEYS=/);

    const stat = fs.statSync(outFile);
    assert.equal(stat.mode & 0o777, 0o600);

    const content = fs.readFileSync(outFile, "utf8");
    const map = new Map<string, string>();
    for (const line of content.split(/\r?\n/)) {
      if (!line || line.startsWith("#")) continue;
      const idx = line.indexOf("=");
      if (idx > 0) map.set(line.slice(0, idx), line.slice(idx + 1));
    }

    assert.equal(map.get("WEB_DOMAIN"), "planny.duckdns.org");
    assert.equal(map.get("API_DOMAIN"), "api-planny.duckdns.org");
    assert.equal(map.get("ACME_EMAIL"), "ops@planny.example");
    assert.equal(map.get("OPENAI_API_KEY"), "sk-test-secret-never-print");
    assert.ok((map.get("POSTGRES_PASSWORD") ?? "").length >= 32);
    assert.ok((map.get("PLANNY_AUTH_RATE_LIMIT_BFF_SECRET") ?? "").length >= 32);
    assert.doesNotMatch(first, new RegExp(map.get("POSTGRES_PASSWORD")!));
    assert.doesNotMatch(first, new RegExp(map.get("PLANNY_AUTH_RATE_LIMIT_BFF_SECRET")!));

    const jwks = JSON.parse(map.get("PLANNY_JWT_KEYS") ?? "{}") as {
      keys?: Array<Record<string, unknown>>;
    };
    assert.ok(Array.isArray(jwks.keys) && jwks.keys.length === 1);
    const key = jwks.keys[0];
    assert.equal(key.kty, "EC");
    assert.equal(key.crv, "P-256");
    assert.equal(key.alg, "ES256");
    assert.equal(key.use, "sig");
    assert.equal(typeof key.x, "string");
    assert.equal(typeof key.y, "string");
    assert.equal(typeof key.d, "string");
    assert.equal(typeof key.kid, "string");
    assert.ok((key.kid as string).length > 0);

    // --force 없이 다시 실행하면 기존 파일을 덮어쓰지 않고 실패한다
    const overwrite = spawnSync(script, ["--output", outFile], { env, encoding: "utf8" });
    assert.notEqual(overwrite.status, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

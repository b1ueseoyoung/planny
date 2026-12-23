import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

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

test("운영 Compose는 DB·앱 포트를 외부에 열지 않고 프록시·BFF 비밀키를 올바르게 연결한다", () => {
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
  assert.match(compose, /PLANNY_AUTH_RATELIMIT_BFFSECRET:/);
  assert.match(compose, /PLANNY_AUTH_RATELIMIT_TRUSTEDPROXIES:/);
  assert.match(compose, /PLANNY_JWT_KEYS:/);
  assert.match(compose, /OPENAI_API_KEY:/);
  assert.match(compose, /OPENAI_MODEL:/);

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

test("배포·백업·복구·스모크 셸 스크립트가 문법 오류 없이 실행 가능하다", () => {
  const scripts = [
    "deploy/scripts/backup-db.sh",
    "deploy/scripts/restore-db.sh",
    "deploy/scripts/smoke-check.sh",
  ];

  for (const script of scripts) {
    const abs = path.join(ROOT, script);
    const stat = fs.statSync(abs);
    assert.ok((stat.mode & 0o111) !== 0, `${script}에 실행 권한(+x)이 있어야 합니다`);
    execFileSync("bash", ["-n", abs], { stdio: "pipe" });
  }
});

# Planny 운영 배포 가이드 (이슈 #79)

모바일 앱과 웹이 인터넷에서 안전하게 접속할 수 있도록 **Next.js(웹 + AI API)**, **Spring Boot(인증 + 데이터 API)**, **PostgreSQL 19**, **Caddy(자동 HTTPS + 리버스 프록시)**를 배포하는 방법입니다.

---

## 1. 배포 방식과 예상 비용 비교

| 구성안 | 구성 요소 | 예상 월 비용 | 장점 | 주의할 점 |
| --- | --- | --- | --- | --- |
| **안 A (권장 · 단일 VPS + Docker Compose)** | Hetzner CX22 / Oracle Cloud / Lightsail 1대 + `deploy/compose.prod.yaml` | **약 6,000~10,000원/월** (Oracle Free Tier는 무료) | Caddy 자동 HTTPS, DB·Spring·Next 내부망 격리, 백업 스크립트 그대로 실행, 비용 예측 쉬움 | 서버 OS 보안 업데이트·백업 크론을 직접 유지 |
| **안 B (관리형 분리 배포)** | Vercel(Next) + Google Cloud Run(Spring) + Neon/Supabase(PostgreSQL) | **초기 무료~15,000원/월** | 서버 패치 불필요, 자동 스케일 | 무료 DB 절전(cold start), Cloud Run 다중 인스턴스 시 메모리 기반 호출 제한 분산 |

> **호출 횟수 제한 참고**: 현재 로그인·가입 IP 제한(Spring)과 AI 분당·일일 한도(Next)는 각 서버 **1대의 메모리**에 셉니다. 단일 인스턴스로 시작하는 **안 A**에서 가장 예측 가능하게 동작하며, 추후 서버를 2대 이상으로 늘릴 때는 Redis 등 공용 저장소로 옮겨야 합니다.

---

## 2. 도메인과 HTTPS 연결 (안 A 기준)

1. 도메인 DNS에 A(또는 AAAA) 레코드 2개를 서버 공인 IP로 지정합니다.
   - `planny.example.com` → 웹 + Next AI API (`EXPO_PUBLIC_AI_URL`)
   - `api.planny.example.com` → Spring API (`EXPO_PUBLIC_API_URL`)
2. 서버 방화벽에서 **TCP 80, TCP 443(HTTPS), UDP 443(HTTP/3), SSH(22)**만 열고, **3000·8080·5432는 절대 열지 않습니다.**
3. `deploy/Caddyfile`이 Let's Encrypt 인증서를 자동 발급·갱신하고, 모든 외부 요청에 실제 접속 IP로 `X-Forwarded-For`를 덮어써서 내부 컨테이너로 전달합니다.
   - 앞단에 Cloudflare 등 CDN 프록시를 추가로 둘 경우에는 `deploy/Caddyfile` 주석에 따라 `trusted_proxies`를 추가하세요.

---

## 3. 비밀값 생성과 관리

운영 비밀값은 저장소에 절대 커밋하지 않고, 서버의 `deploy/.env.prod`(권한 `600`) 또는 클라우드 Secret Manager에만 둡니다.

```bash
cp deploy/.env.prod.example deploy/.env.prod
chmod 600 deploy/.env.prod
```

필수 비밀값 생성 명령:

```bash
# 1) DB 비밀번호
openssl rand -base64 32

# 2) Next BFF ↔ Spring 공유 비밀키 (X-Planny-Client-Ip 검증용)
openssl rand -hex 32

# 3) Spring JWT ES256 서명 키(JWKS JSON)
cd server && ./gradlew -q generateJwtKey
```

`deploy/.env.prod`에 아래 항목을 채웁니다.
- `WEB_DOMAIN`, `API_DOMAIN`, `ACME_EMAIL`
- `POSTGRES_PASSWORD`
- `PLANNY_JWT_KEYS` (한 줄 JSON)
- `PLANNY_AUTH_RATE_LIMIT_BFF_SECRET` (Compose가 Next와 Spring 양쪽에 자동 주입)
- `OPENAI_API_KEY` (+ 선택 `OPENAI_MODEL`, 기본 `gpt-4.1-mini`), `GEMINI_API_KEY` 또는 `ANTHROPIC_API_KEY` (유료 키는 제공자 콘솔에서 월간 지출 상한을 함께 설정하세요)

---

## 4. 컨테이너 실행 및 업데이트

Spring 컨테이너 이미지(`ghcr.io/b1ueseoyoung/planny-server:latest`)는 `main` 머지 시 서버 CI가 자동으로 빌드해 올립니다.

```bash
# 최초 실행 (Next는 로컬 Dockerfile로 빌드, Spring은 GHCR에서 pull)
docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml up -d --build

# 상태 확인 (모두 healthy 여야 함)
docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml ps

# 배포 업데이트 (최신 main 반영 후)
git pull --ff-only
docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml pull server
docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml up -d --build
```

---

## 5. PostgreSQL 백업 및 복구 훈련

### 수동 백업 실행
```bash
./deploy/scripts/backup-db.sh
```
- `deploy/backups/planny-YYYYMMDDTHHMMSSZ.dump` (커스텀 압축 포맷)와 `.sha256` 체크섬을 생성합니다.
- 기본 14일(`RETENTION_DAYS=14`) 지난 로컬 백업을 자동 정리합니다. 가능하면 별도 오브젝트 스토리지(S3/R2 등)로 암호화 사본을 주기적으로 동기화하세요.

### 매일 새벽 4시(UTC+9 = UTC 19시) 자동 백업 크론 등록 예시
```cron
0 19 * * * /srv/planny/deploy/scripts/backup-db.sh >> /var/log/planny-backup.log 2>&1
```

### 무중단 복구 검증 훈련 (운영 DB 영향 없음)
```bash
./deploy/scripts/restore-db.sh --verify-temp deploy/backups/planny-YYYYMMDDTHHMMSSZ.dump
```
임시 데이터베이스에 복구한 뒤 Flyway 마이그레이션 이력과 `users`, `calendar_events`, `transactions` 테이블 건수를 검증하고 임시 DB를 깔끔하게 지웁니다.

### 실제 장애 시 운영 DB 복구
```bash
./deploy/scripts/restore-db.sh --replace-prod deploy/backups/planny-YYYYMMDDTHHMMSSZ.dump --confirm
```

---

## 6. 휴대폰 데이터망(LTE/5G) 접속 확인

Wi-Fi를 끈 휴대폰(또는 테더링한 컴퓨터)에서 아래 두 단계를 확인합니다.

1. 스모크 점검 스크립트 실행:
   ```bash
   ./deploy/scripts/smoke-check.sh https://planny.example.com https://api.planny.example.com
   ```
   - `GET /actuator/health/readiness` → `UP`
   - `GET /.well-known/jwks.json` → `P-256` 공개 키 확인
   - `GET /api/status` → `serverConfigured: true`
   - 미인증 `POST /api/predict` → `401` 차단 확인
   - HTTPS + `Strict-Transport-Security` 헤더 확인
2. 모바일 앱에 `EXPO_PUBLIC_API_URL=https://api.planny.example.com`, `EXPO_PUBLIC_AI_URL=https://planny.example.com`을 설정해 로그인, 일정 AI 예측, 웹↔앱 예산 잔액 동기화를 확인합니다.

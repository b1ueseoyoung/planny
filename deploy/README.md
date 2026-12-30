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
- `OPENAI_API_KEY` (+ 선택 `OPENAI_MODEL`, 기본 `gpt-6-luna`), `GEMINI_API_KEY` 또는 `ANTHROPIC_API_KEY` (유료 키는 제공자 콘솔에서 월간 지출 상한을 함께 설정하세요)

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

---

## 7. Oracle Cloud Always Free (ARM64 · 무료) 단계별 배포 가이드

평생 무료 티어(Ampere A1, ARM64)로 Planny 전체 스택을 띄우는 순서입니다. `deploy/compose.prod.yaml`에 `server` 네이티브 빌드 설정이 포함되어 있어 ARM64에서도 추가 설정 없이 그대로 동작합니다.

### Step 1. Oracle Cloud 가입 및 VM 인스턴스 생성
1. Oracle Cloud 가입 시 홈 리전으로 **South Korea Central (Seoul)** 또는 **South Korea North (Chuncheon)**을 선택합니다. (가입 시 해외결제 카드 본인 확인용 소액 승인 후 취소됩니다.)
2. **Compute → Instances → Create instance**에서 아래 사양을 선택합니다.
   - **Image:** Ubuntu 24.04 (Canonical Ubuntu 24.04, ARM64)
   - **Shape:** `VM.Standard.A1.Flex` (`Always Free-eligible` 표시 확인)
     - 무료 한도 합계: **최대 4 OCPU / 24GB RAM** (추천: 2 OCPU / 12GB RAM 이상, 부트 볼륨 50GB)
     - *"Out of host capacity"*가 뜨면 다른 가용 도메인(AD)을 고르거나 시간대를 바꿔 재시도하고, 그래도 막히면 2 OCPU / 12GB로 낮춰 시도해 보세요.
   - **SSH Keys:** **Save private key**로 내려받은 `.key` 파일을 안전한 곳에 보관합니다.
3. 생성 완료 후 **Public IP address**를 메모합니다.

### Step 2. 방화벽 2곳에서 80 / 443 열기 (중요!)
Oracle Ubuntu 서버는 **클라우드 콘솔(VCN)**과 **OS 내부(`iptables`)** 두 곳을 모두 열어야 Caddy가 HTTPS 인증서를 발급할 수 있습니다.

1. **OCI 콘솔:** 인스턴스 상세 → **Subnet** 클릭 → **Default Security List** → **Add Ingress Rules**
   - Source CIDR: `0.0.0.0/0`, IP Protocol: `TCP`, Destination Port Range: `80,443`
   - Source CIDR: `0.0.0.0/0`, IP Protocol: `UDP`, Destination Port Range: `443`
   - *(3000·8080·5432는 절대 열지 않습니다.)*
2. **서버 SSH 접속 후 OS 방화벽 해제:**
   ```bash
   ssh -i /경로/ssh-key.key ubuntu@<서버공인IP>

   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p udp --dport 443 -j ACCEPT
   sudo apt-get update && sudo apt-get install -y iptables-persistent
   sudo netfilter-persistent save
   ```

### Step 3. 도메인 2개 연결 (개인 도메인 또는 무료 DuckDNS)
- **개인 도메인(가비아·Cloudflare·Porkbun 등):** `A` 레코드 2개를 `<서버공인IP>`로 지정
  - `planny.내도메인` → 웹 + Next AI API
  - `api.내도메인` → Spring API
- **무료 DuckDNS (https://www.duckdns.org):** 서브도메인 2개(예: `planny-web.duckdns.org`, `planny-api.duckdns.org`)를 만들어 둘 다 `<서버공인IP>`로 지정합니다. (도메인에 하이픈 `-`만 쓰면 별도 비용 없이 Let's Encrypt HTTPS가 바로 발급됩니다.)

### Step 4. Docker 설치 · 비밀값 자동 생성 · 서버 기동
```bash
# 1) Docker & Compose 플러그인 설치
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"
newgrp docker

# 2) 저장소 받기
sudo mkdir -p /srv/planny && sudo chown "$USER:$USER" /srv/planny
git clone https://github.com/b1ueseoyoung/planny.git /srv/planny
cd /srv/planny

# 3) deploy/.env.prod 자동 생성 (DB 비밀번호·BFF 비밀키·ES256 JWT 키 자동 발급)
./deploy/scripts/init-env.sh

# 4) ARM64 네이티브 빌드 및 실행 (최초 1회는 Gradle/Next 빌드로 5~10분 소요)
docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml up -d --build

# 5) 4개 컨테이너 모두 healthy 확인
docker compose --env-file deploy/.env.prod -f deploy/compose.prod.yaml ps
```

> `init-env.sh`는 서버에 JDK나 Node가 없어도 `docker run --rm node:22-alpine`으로 `PLANNY_JWT_KEYS`(ES256 P-256)를 자동 생성하고, 파일 권한을 `600`으로 잠급니다. 생성된 비밀값은 화면에 출력하지 않습니다.

### Step 5. 외부 접속 검증 & 모바일 앱(APK · IPA) 연결
1. 스모크 점검 스크립트 실행:
   ```bash
   ./deploy/scripts/smoke-check.sh https://<웹도메인> https://<API도메인>
   ```
2. GitHub 저장소 **Settings → Secrets and variables → Actions → Variables**에 아래 두 변수를 추가합니다.
   - `EXPO_PUBLIC_API_URL` = `https://<API도메인>`
   - `EXPO_PUBLIC_AI_URL` = `https://<웹도메인>`
3. GitHub **Actions** 탭에서 **Android APK 빌드** 또는 **iOS IPA 빌드**를 다시 실행해 설치하면, 휴대폰에서도 로그인·동기화·OpenAI 질문/코칭·영수증 인식이 모두 연결됩니다.
4. *(권장)* 매일 자동 DB 백업 등록:
   ```bash
   (crontab -l 2>/dev/null; echo "0 19 * * * /srv/planny/deploy/scripts/backup-db.sh >> /var/log/planny-backup.log 2>&1") | crontab -
   ```


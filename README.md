<h1 align="center">📦 Planny</h1>
<p align="center"><b>일정을 담으면 이번 달 지출을 먼저 보여주는 AI 미래 소비 캘린더</b><br><br>
  돈을 쓴 뒤에 뒤늦게 적는 가계부가 아니라,<br>
  <b>약속을 넣는 순간 이번 달 예산이 어떻게 바뀔지 먼저 보여 주는</b> 미래 소비 내비게이션입니다.</p>

<p align="center">
  <a href="https://github.com/b1ueseoyoung/planny/actions/workflows/android-apk.yml"><img alt="Android APK 빌드" src="https://img.shields.io/badge/Android_APK-Actions에서_내려받기-3DDC84?style=for-the-badge&logo=android&logoColor=white&labelColor=17181B"></a>
  <a href="https://github.com/b1ueseoyoung/planny/actions/workflows/ios-build.yml"><img alt="iOS IPA 빌드" src="https://img.shields.io/badge/iOS_IPA-무료_사이드로딩_빌드-000000?style=for-the-badge&logo=apple&logoColor=white&labelColor=17181B"></a>
  <a href="https://app.notion.com/p/422830fac55f8096ac6ef9c311d0bc02"><img alt="기획서 보기" src="https://img.shields.io/badge/Notion-기획서_보기-FFB057?style=for-the-badge&logo=notion&logoColor=17181B&labelColor=17181B"></a><br>
  <sub>웹(PWA) · Android APK · iOS IPA · 회원가입 없이 기기 내부 무료 사용 가능</sub>
</p>

<p align="center">
  <img src="docs/images/app-box.jpg" width="880" alt="Planny 모바일 '이번 달 상자' 화면 4종. 남는 돈을 금액과 치킨 12마리로 보여 주는 화면, 예산 초과 경고 화면, 라이트 테마 화면"><br>
  <sub><b>이번 달 상자</b> — 한 달 예산이 상자 크기가 되고, 쓴 돈과 앞으로 쓸 돈이 3D 물건으로 쌓입니다. 남는 돈은 금액과 치킨·커피 개수로 번갈아 알려 줘요.</sub>
</p>

## 무엇이 다른가

| 📦 눈으로 보는 이번 달 상자 | 🤖 AI는 이해만, 계산은 코드가 | 🔒 비로그인 기기 완결 · 안전 크레딧 |
| :-- | :-- | :-- |
| 예산 안에 들어오면 점선 아래로 차곡차곡 쌓이고, 넘치면 점선 위로 튀어나옵니다. 첫 사용자도 3단계 온보딩의 하루 생활비 기준값으로 예측이 흔들리지 않아요. | AI는 "토요일 성수동 친구 모임" 같은 문장 이해·영수증 추출·자연어 설명만 맡고, 잔액·합계·정확도 계산은 공용 코어(`@planny/core`)가 웹·앱 1원까지 똑같이 계산해요. | 로그인하지 않으면 모든 기록과 규칙 예측이 기기 안(`localStorage` / `SQLite`)에서만 동작해 외부로 전송되지 않아요. 로그인 AI는 계정별 월 30크레딧과 실패 시 자동 환불을 지원해요. |

## 핵심 기능과 사용법

### 1. 문장으로 일정 넣기 → AI 비용 예측 & 상자 미리보기

1. **일정 넣기**에서 `"이번 주 토요일 성수동 친구 모임"` 또는 `"다음 달 5일부터 부산 2박 3일 여행"`처럼 편하게 적어요.
2. AI(또는 기기 규칙)가 날짜·인원·결제 주체(더치페이·회사 법카·무료 등)·과거 소비 편차를 반영해 예상 지출을 계산하고, **이 일정을 넣었을 때 월말 상자가 어떻게 바뀌는지** 미리 보여 줘요.
3. 예상 항목을 원하는 대로 고쳐 저장하면 물건이 상자에 바로 반영돼요.

<p align="center">
  <img src="docs/images/app-add-event.jpg" width="820" alt="일정 넣기 화면. 문장을 입력하면 저녁 회사 회식 30,000원, 부산 2박 3일 여행 480,000원의 예상 비용과 이번 달 상자 잔액 변화를 미리 보여 주는 모습"><br>
  <sub>일정을 추가하기 전에 "치킨 12마리 → 11마리"처럼 이번 달 예산에 미치는 영향을 먼저 확인할 수 있어요.</sub>
</p>

### 2. 달력 · 하루 지출 · 일정 상세 (예상 vs 실제)

- **달력**에서 날짜별 쓴 돈과 앞으로 쓸 돈을 한눈에 보고, 통신비·구독료 같은 **앞으로 나갈 고정 지출**까지 함께 확인해요.
- **일정 상세**에서는 예상 항목·절약 팁을 확인하고, 약속이 끝난 뒤 실제 지출을 연결하면 예상과 실제 차이를 비교해 다음 예측을 더 정확하게 보정해요. (웹에서는 더치페이 정산 계산기도 함께 제공해요.)

<p align="center">
  <img src="docs/images/app-calendar-event.jpg" width="880" alt="모바일 달력 화면, 날짜별 지출 및 앞으로 나갈 돈 목록, 다가오는 일정 상세와 완료된 일정의 예상 대비 실제 지출 비교"><br>
  <sub>달력 월 요약 아래 <b>소비 분석 보기</b>로 바로 이동해 30일·3개월·전월 비교와 6개월 추이를 볼 수 있어요.</sub>
</p>

### 3. 지출 기록 4가지 방법 (직접 · 문자 · 영수증 · 자동 기록)

지출 입력 창 하나로 상황에 맞게 가장 빠른 방법을 골라 적을 수 있어요.

| 방법 | 동작 방식 | 특징 |
| --- | --- | --- |
| **직접 적기** | 금액·사용처·카테고리·날짜 입력 | 3D 오브젝트와 함께 즉시 상자에 반영 |
| **결제 문자 붙여넣기** | 카드 승인 문자 여러 건을 한 번에 붙여넣기 | 기기 규칙 파서 우선 추출 · 취소/환불 자동 제외 · 같은 날 일정 자동 연결 |
| **영수증 촬영** | 카메라 촬영 또는 앨범에서 영수증 사진 선택 | OpenAI Vision(`POST /api/parse-receipt`)으로 상호·금액·날짜 추출 · 서버 미보관 · 실패 시 크레딧 자동 환불 |
| **Android 결제 알림 자동 기록** | 설정에서 선택한 카드·페이 앱 13종 알림 감지 | 문자(SMS)·메신저 앱 제외 · 카드+페이 중복(3분 창) 억제 · 승인 취소 시 대기 항목 자동 제거 · **`확인할 결제` 대기함**에서 확인 후 저장 |

<p align="center">
  <img src="docs/images/app-expense.jpg" width="820" alt="모바일 지출 적기 모달. 3D 오브젝트, 숫자 키패드, 카테고리 선택, 쓴 돈 고치기 화면"><br>
  <sub>새 지출 창 상단에서 <b>직접 적기 · 문자 붙여넣기 · 영수증 촬영</b>을 한 번에 전환하고, 감지된 결제 알림은 상자 홈의 <b>확인할 결제 N건</b> 배지에서 확인해요.</sub>
</p>

### 4. AI 소비 질문 · 대화 속 일정 등록 · 소비 분석

- **AI 질문 (`/chat`)**: `"이번 주에 약속 하나 더 잡아도 될까?"`, `"민지 언제 만났지?"`처럼 내 기록을 바탕으로 바로 답하고, `"토요일 성수동 친구 모임 일정 추가해 줘"`라고 말하면 **원클릭 일정 등록 카드**를 띄워 줘요.
- **소비 분석 (`/insights`)**: 최근 30일 · 3개월 · 전월 비교, 6개월 지출 추이, 완료 일정 예측 정확도, 자주 간 곳을 기기에서 즉시 계산하고, 사용자가 **`AI 코칭 받기`**를 눌렀을 때만 크레딧을 사용해 맞춤 코칭을 받아요.

<p align="center">
  <img src="docs/images/web-ai-showcase.png" width="900" alt="Planny 웹 3화면 쇼케이스: 홈 캘린더와 월말 예상 잔액, AI 질문의 원클릭 일정 추가 카드, 소비 분석과 6개월 소비 추이 차트"><br>
  <sub>웹(PWA)과 모바일 앱 모두 동일한 <code>@planny/core</code> 계산 엔진과 AI 엔드포인트를 공유합니다.</sub>
</p>

## 정량 지표 · AI 예측 평가

> [!IMPORTANT]
> 일정 문장 이해 평가는 실제 사용자 데이터가 아닌 합성 벤치마크 28문장(104개 필드 체크, [`evals/prediction/cases.ts`](evals/prediction/cases.ts))으로 고정 기준일·빈 이력 상태에서 문장 이해 단계만 비교한 결과입니다. 전체 기록은 [`OPENAI-BASELINE.md`](evals/prediction/OPENAI-BASELINE.md)와 [`BASELINE.md`](evals/prediction/BASELINE.md)에 있습니다.

### 일정 문장 이해 평가 (28문장 · 104필드, 2026-12-23)

| 공급자 | 모델 설정 | 문장 전체 통과 | 필드 통과 | 오류 / 미실행 | 평균 응답 시간 (p50 / p95) | 판정 |
| --- | --- | :---: | :---: | :---: | --- | :---: |
| `rules` (기기 내 규칙) | 네트워크 0회 | 25 / 28 (89.3%) | 101 / 104 (97.1%) | 0 / 0 | 1ms (0ms / 2ms) | 오프라인 기본 |
| **`openai` (기본 AI)** | **`gpt-6-luna` (`reasoning_effort: none`)** | **28 / 28 (100.0%)** | **104 / 104 (100.0%)** | **0 / 0** | **1.61s** (1.56s / 2.35s) | ✅ |

- 규칙 엔진이 놓친 3문장(본인 포함 인원 추론, 혼자 일정, 1차 법카 + 2차 개인 부담 복합 결제)까지 OpenAI 구조화 출력이 모두 통과했어요.
- **공정 사용 한도 (Spring DB 원장)**: 로그인 계정당 **월 30 AI 크레딧**(질문·코칭·영수증·문자 보조 추출, 매월 1일 KST 초기화) + 일정 예상 **일 20회** · AI 실패나 영수증 인식 0건 시 크레딧 **자동 환불**.
- **자동 테스트**: 웹·코어·보안 단위 테스트 **79+건**, 모바일 단위·물리·대비·알림 테스트 **43건**, 서버 **Spring Boot + Testcontainers(PostgreSQL)** 통합 테스트.

## 아키텍처 & 데이터 흐름

### AI 이해와 코드 계산 분리 파이프라인

AI에게 덧셈·뺄셈을 맡기면 숫자가 틀릴 수 있기 때문에, **AI는 문장 이해·영수증 추출·자연어 설명만** 담당하고 **모든 예산·잔액·통계 계산은 `@planny/core` 코드**가 수행합니다.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.png">
    <img src="docs/images/flow-light.png" width="100%" alt="Planny 데이터 처리 흐름: 사용자 입력(일정 문장·AI 질문·영수증 사진·결제 알림) → 입력 분기 → 로그인 시 ES256 인증 및 크레딧 가드 → AI 구조화 출력/Vision → @planny/core 결정론적 계산 → SQLite/localStorage 저장 및 Spring DB 동기화. 비로그인·오프라인·한도 소진 시 서버 전송 없이 기기 내 규칙 엔진으로 자동 전환">
  </picture>
</p>

### 전체 시스템 아키텍처

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/arch-dark.png">
    <img src="docs/images/arch-light.png" width="100%" alt="Planny 전체 시스템 아키텍처: 웹 PWA(Next.js 16)와 모바일 앱(Expo 58·RN 0.88)이 @planny/core를 공유하고, AI 요청은 Next.js BFF 게이트웨이(ES256 JWKS·크레딧·한도 가드)를 거쳐 OpenAI/Gemini/Claude로 최소 요약만 전달. 계정·일정·지출·크레딧 원장은 Spring Boot 4.2(Java 25)와 PostgreSQL 19(Flyway V1~V5)에 저장하며 GitHub Actions에서 Android APK와 iOS IPA를 자동 빌드">
  </picture>
</p>

## 기술 스택

![Next.js](https://img.shields.io/badge/Next.js-16.5-000000?logo=nextdotjs&logoColor=white) ![React](https://img.shields.io/badge/React-19.3-61DAFB?logo=react&logoColor=black) ![Expo](https://img.shields.io/badge/Expo-SDK_58-000020?logo=expo&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white) ![Spring Boot](https://img.shields.io/badge/Spring_Boot-4.2-6DB33F?logo=springboot&logoColor=white) ![Java](https://img.shields.io/badge/Java-25-ED8B00?logo=openjdk&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-19-4169E1?logo=postgresql&logoColor=white) ![OpenAI](https://img.shields.io/badge/OpenAI-gpt--6--luna-412991?logo=openai&logoColor=white)

- **웹 · 공용 코어:** Next.js 16 (App Router · Turbopack), React 19, TypeScript, Tailwind CSS 4, Zod, `@planny/core` (웹↔앱 1원 단위 동일 계산), Wanted Sans
- **모바일 앱 (`apps/mobile`):** Expo 58, Expo Router, React Native 0.88, `matter-js` (이번 달 상자 물리 엔진), `expo-sqlite`, `expo-secure-store`, `expo-image-picker`, Android `NotificationListenerService` 자체 Config Plugin
- **AI 게이트웨이 (Next.js BFF):** OpenAI (`gpt-6-luna` Structured Outputs & Vision), Google Gemini, Anthropic Claude 전환 지원, ES256 JWKS 로컬 검증, IP/계정 크레딧 가드 및 실패 시 자동 환불
- **백엔드 API (`server/`):** Java 25, Spring Boot 4.2, Spring Modulith, PostgreSQL 19, Flyway(V1~V5), ES256 JWT + Refresh Token 회전, HIBP 비밀번호 유출 확인(k-익명성), Testcontainers, OpenTelemetry
- **CI/CD:** GitHub Actions (웹·모바일·서버 PR 자동 검증, Android Release APK 및 iOS 미서명 IPA 자동 빌드)

## 모바일 앱 설치 (Android APK · iOS IPA)

유료 스토어 등록 없이도 GitHub Actions에서 최신 설치 파일을 바로 빌드해 내려받을 수 있어요.

1. **Android (APK 직접 설치)**
   - 저장소 **Actions → [Android APK 빌드](https://github.com/b1ueseoyoung/planny/actions/workflows/android-apk.yml) → Run workflow** 실행
   - 완료 후 하단 **Artifacts → `planny-android-apk`**를 내려받아 압축을 풀고 `planny-android.apk`를 휴대폰에 설치해요.
2. **iOS (무료 Apple ID 사이드로딩 / Mac 시뮬레이터)**
   - 저장소 **Actions → [iOS IPA 빌드](https://github.com/b1ueseoyoung/planny/actions/workflows/ios-build.yml) → Run workflow** 실행
   - `device_unsigned_ipa`(기본값)로 내려받은 `planny-ios-unsigned.ipa`를 **Sideloadly** 또는 **AltStore**에서 본인 무료 Apple ID로 서명해 아이폰에 설치하거나, `simulator`로 Mac Xcode 시뮬레이터에서 바로 실행해요.

> [!TIP]
> 배포된 서버/웹 주소가 있다면 GitHub 저장소 `Settings → Secrets and variables → Actions → Variables`에 `EXPO_PUBLIC_API_URL`과 `EXPO_PUBLIC_AI_URL`을 넣어 두세요. 이후 빌드되는 APK·IPA에 로그인·동기화·AI 기능이 자동으로 연결됩니다.

## 로컬에서 실행하기

### 1. 웹 앱 (브라우저 `localStorage`만으로 바로 실행 가능)

```bash
npm install
npm run dev
# → http://localhost:3000 (모바일 폭 440px 기준 UI)
```

### 2. 모바일 앱 (Expo Go)

```bash
cd apps/mobile
npm install
npx expo start
```

### 3. Spring Boot API 서버 (선택 · 로그인 및 멀티 기기 동기화)

Docker Desktop만 켜 두면 JDK·PostgreSQL 19가 자동으로 준비돼요. 자세한 내용은 [`server/README.md`](server/README.md)를 참고해 주세요.

```bash
cd server
./gradlew bootRun
# → http://localhost:8080/swagger-ui.html
```

<details>
<summary><b>환경 변수 · AI 키 · 크레딧 설정 (.env.local)</b></summary>

```bash
cp .env.example .env.local
```

- **AI 공급자 연결**: `.env.local`에 `OPENAI_API_KEY`(기본 모델 `gpt-6-luna`), `GEMINI_API_KEY`, 또는 `ANTHROPIC_API_KEY`를 넣으면 `/api/predict`, `/api/chat`, `/api/insights/summary`, `/api/parse-expense`, `/api/parse-receipt`가 AI로 동작해요. 키가 없어도 규칙 기반으로 동작합니다.
- **서버 연동**: `PLANNY_SERVER_URL=http://localhost:8080`과 `PLANNY_BFF_SECRET`을 맞추면 httpOnly 쿠키 로그인·동기화와 Spring DB 계정별 AI 크레딧(월 30회 · 일정 예상 일 20회)이 연동돼요.
- **개인정보 처리방침**: `/privacy`에서 수집 항목, 외부 AI 전송 범위(영수증 사진 미보관 포함), 계정 탈퇴 절차를 확인할 수 있어요.

</details>

<details>
<summary><b>화면 목록 · 폴더 구조 · 테스트 및 평가 명령</b></summary>

### 주요 화면

| 플랫폼 | 화면 | 역할 |
| --- | --- | --- |
| 모바일 (하단 4탭) | `상자` · `달력` · `일정 넣기` · `설정` | 물리 기반 이번 달 상자, 3단계 온보딩, `왜 그런지 물어보기`(`/chat`), `소비 분석 보기`(`/insights`), `확인할 결제`(`/payment-inbox`), 통합 지출 입력(직접·문자·영수증) |
| 웹 (PWA) | `/` · `/insights` · `/chat` · `/events/new` · `/events/[id]` · `/simulate` · `/search` · `/settings` · `/login` · `/privacy` | 캘린더·예산 전망, AI 질문 및 원클릭 일정 추가, 절약 시뮬레이션, 더치페이 정산, CSV·ICS·JSON 가져오기/내보내기 |

### 폴더 구조

```text
planny/
├─ src/                        Next.js 16 웹 앱 + BFF / AI API 게이트웨이
│  ├─ app/                     라우트 및 API (/api/predict, /chat, /insights/summary, /parse-expense, /parse-receipt, BFF)
│  ├─ components/              화면별 컴포넌트 및 공용 UI
│  └─ lib/                     스토어, OpenAI/Gemini/Claude 연동, ES256 JWKS 검증, 크레딧·한도 가드
├─ packages/core/src/          웹·모바일 공용 순수 계산 엔진 (@planny/core/*)
│  ├─ types.ts                 공용 도메인 타입 (server/ DTO와 동기화)
│  ├─ forecast.ts              월말 예상 잔액·고정 지출·하루 생활비 시작값(daily-baseline) 계산
│  ├─ month-box.ts             이번 달 상자 물건 배치·치킨/커피 환산
│  ├─ expense-paste.ts         카드 승인 문자 파서 및 같은 날 일정 매칭
│  ├─ payment-inbox.ts         카드·페이 앱 13종 allowlist, 3분 중복 억제, 취소 자동 제거
│  ├─ insights.ts              30일/3개월·전월 비교·6개월 추이·예측 정확도
│  └─ assistant/ · predict/    규칙 기반 챗 엔진 및 일정 비용 추정 엔진
├─ apps/mobile/                Expo 58 · React Native 0.88 모바일 앱
│  ├─ app/                     Expo Router 화면 (4탭 + chat, insights, payment-inbox, events/[id], auth)
│  ├─ plugins/                 Android NotificationListenerService 자체 Expo Config Plugin
│  └─ src/                     matter-js 상자 UI, SQLite·SecureStore, API 클라이언트, 네이티브 브리지
├─ server/                     Spring Boot 4.2 · Java 25 · PostgreSQL 19 API 서버
├─ evals/prediction/           일정 문장 이해 28문장 평가 도구 및 기준선 기록
└─ deploy/                     운영 Docker Compose + Caddy 배포 스택
```

### 테스트 및 평가 명령

```bash
# 웹 · 공용 코어 · 보안 테스트 및 빌드
npm test
npx tsc --noEmit && npm run lint && npm run typecheck:core && npm run build

# 모바일 타입 · 린트 · 단위 테스트 (43건)
cd apps/mobile && npm run typecheck && npm run lint && npm test

# 일정 예측 벤치마크 (규칙 vs OpenAI)
npm run eval:prediction -- --provider rules
npm run eval:prediction -- --provider openai --limit 28
```

</details>

## 개발 문서 · 기여

- 브랜치, 커밋 메시지, PR, 라벨 규칙은 [`CONTRIBUTING.md`](CONTRIBUTING.md)에 있습니다.
- 서버 API 상세와 로컬 실행 방법은 [`server/README.md`](server/README.md)에 있습니다.
- 예측 벤치마크 기준과 결과는 [`evals/prediction/README.md`](evals/prediction/README.md) · [`OPENAI-BASELINE.md`](evals/prediction/OPENAI-BASELINE.md)에 있습니다.

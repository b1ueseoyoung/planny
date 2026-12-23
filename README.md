# Planny

**AI 미래 소비 캘린더.** 캘린더에 일정을 넣으면 AI가 그 일정에 드는 돈을 예측하고, 이번 달 예산에 어떤 영향이 있는지와 어떻게 줄이면 되는지 알려주는 앱이에요. "가계부"가 아니라 **미래 소비 내비게이션**이 목표예요.

- 기획서: [Notion - AI 기반 미래 소비 예측 캘린더](https://app.notion.com/p/422830fac55f8096ac6ef9c311d0bc02)

> 프론트엔드는 브라우저 `localStorage`만으로도 모든 기능을 쓸 수 있고, `server/`(Spring Boot API)를 연결하면 httpOnly 쿠키 기반 로그인과 멀티 기기 동기화로 동작해요.

## 실행

```bash
npm install
npm run dev
```

http://localhost:3000 을 열면 돼요. 휴대폰 화면 기준(최대 폭 440px)이라 브라우저 개발자 도구의 모바일 보기로 보면 편해요. 처음 열면 오늘 날짜 기준 샘플 데이터가 만들어지고, 로그인하지 않으면 데이터는 브라우저 `localStorage`에 저장돼요.

### AI 예측 · 서버 동기화 켜기 (선택)

```bash
cp .env.example .env.local
```

- **AI 예측·어시스턴트·코칭**: `.env.local`에 `GEMINI_API_KEY` 또는 `ANTHROPIC_API_KEY`를 넣으면 `/api/predict`가 AI로 문장을 이해하고, `/api/chat`(소비·일정 질문)과 `/api/insights/summary`(소비 분석 코칭)가 계산된 지표를 자연스럽게 설명해요. 키가 없어도 모든 기능이 규칙 기반으로 똑같이 정확하게 동작하며, 연결 상태는 `/settings`에서 확인할 수 있어요(`GET /api/status`).
- **AI 호출 한도**: 로그인 없이도 쓸 수 있어서 AI를 실제로 부르는 요청만 주소별 분당 20회, 전체 하루 1000회로 제한해요. 넘으면 오류 대신 규칙 기반 결과를 주고, `AI_RATE_LIMIT_PER_MINUTE`와 `AI_DAILY_LIMIT`로 바꿀 수 있어요. 한도는 서버 프로세스 메모리에서 세기 때문에 서버를 여러 대로 늘리면 공용 저장소가 필요해요. 로그인은 주소별 15분 30회, 가입은 주소별 1시간 10회로 막아요.
- **서버 연동**: `.env.local`에 `PLANNY_SERVER_URL=http://localhost:8080`을 넣고 아래 Spring Boot 서버를 켜면 `/login`과 `/settings`에서 가입·로그인·자동 동기화를 쓸 수 있어요.
- **로그아웃**: 계정 데이터(거래, 일정, 고정 지출, 목표, 예산)를 이 기기에서 지우고 처음 안내가 다시 나와요. 서버에 저장되지 않은 변경이 있으면 지우기 전에 한 번 물어요. 계정 탈퇴는 기기 데이터를 그대로 남겨요.

## 서버

`server/` 폴더에 API 서버(Spring Boot 4.2, Java 25, PostgreSQL 19)가 있어요. 가입과 로그인, 내 정보, 일정, 거래, 내 데이터 전체를 저장하고 Next.js BFF(`/api/auth/*`, `/api/app-data`, `/api/me`, `/api/events/*`, `/api/transactions/*`)와 httpOnly 쿠키로 연결돼요.

```bash
cd server
./gradlew bootRun
```

Docker Desktop만 켜 두면 JDK와 DB는 알아서 준비돼요. http://localhost:8080/swagger-ui.html 에서 API를 바로 불러 볼 수 있어요. 자세한 건 [server/README.md](server/README.md)에 있어요.

## 화면

| 경로 | 화면 | 컴포넌트 |
| --- | --- | --- |
| `/` | 홈: 첫 방문 온보딩, 스마트 알림 배너, 주간/월 달력, 결제 문자 붙여넣기·지출 직접 기록, 예측 타일·카드, 다가오는 지출, 카테고리별 | `components/home/` |
| `/insights` | 분석: 최근 30일·3개월·전월 비교, 6개월 소비 추이 차트, AI 맞춤 코칭, 카테고리별·요일별·장소별·예측 정확도 | `components/insights/` |
| `/chat` | AI 질문: 함께한 사람("민지 언제 만났지?"), 예산·지출 조회, 채팅 내 원클릭 일정 추가("토요일 모임 추가해 줘") | `components/chat/` |
| `/events/new` | 일정 추가: 문장 입력 → 예상 지출(기간·인원·정확도 편차 보정)·반복 일정(매주/격주/매달) → 예산 영향 → 저장 | `components/events/` |
| `/events/[id]` | 일정 상세: 일정·예상 항목 수정, 예측 근거·절약 팁, 예상 vs 실제 비교, 실제 지출 연결·추가, 더치페이 정산 계산기 | `components/events/` |
| `/simulate` | 조정: 카테고리·일정별 절약 시뮬레이션, 못 줄이는 카테고리 제외, 월별 절약 목표 저장 및 홈 반영 | `components/simulate/` |
| `/search` | 검색: 일정(제목·장소·함께한 사람) 및 지출(사용처·카테고리) 통합 검색 | `components/search/` |
| `/settings` | 설정: 계정·서버 동기화(보조 설정 포함), 비밀번호 바꾸기, 기본·달별 맞춤 예산, 고정 지출, 카드 CSV 가져오기·내보내기, 외부 캘린더(.ics), 테마, AI 상태, JSON 백업·복원, 빈 가계부 시작 | `components/settings/` |
| `/login` | 인증: 회원가입·로그인, 기기 `localStorage` 데이터 서버 마이그레이션(로그인은 기본 꺼짐, 가입은 기본 켜짐) | `components/auth/` |

## 폴더 구조

```
src/
├─ app/                       라우트 (page.tsx는 얇게, 화면 내용은 components로)
│  ├─ manifest.ts             PWA 웹 앱 매니페스트 (홈 화면 설치 지원)
│  ├─ page.tsx                홈
│  ├─ events/new/page.tsx     일정 추가 (반복 일정 포함)
│  ├─ events/[id]/page.tsx    일정 상세 (더치페이 정산 포함)
│  ├─ insights/page.tsx       소비 분석
│  ├─ chat/page.tsx           AI 소비·일정 질문 및 원클릭 일정 등록
│  ├─ simulate/page.tsx       조정 시뮬레이션
│  ├─ search/page.tsx         통합 검색
│  ├─ settings/page.tsx       설정
│  ├─ login/page.tsx          로그인·회원가입
│  └─ api/                    예측(/predict), 챗봇(/chat), 문자 파싱(/parse-expense), 코칭(/insights/summary), 상태(/status), BFF(/auth/*, /app-data, /me, /me/preferences, /events/*, /transactions/*)
├─ components/
│  ├─ layout/                 앱 틀, 하단 탭, 테마 동기화
│  ├─ ui/                     공용 UI (Card, Button, PageHeader, StatusBadge, CategoryIcon)
│  └─ home/ events/ insights/ chat/ simulate/ search/ settings/ auth/   화면별 컴포넌트
└─ lib/                       웹에서만 쓰는 코드 (브라우저 저장소, 쿠키, AI 키)
   ├─ store.tsx               앱 데이터 상태 + 기기 저장 + 온보딩 + 서버 동기화 (저장과 통신 방법은 platform으로 받음)
   ├─ web/                    platform의 웹 구현 (localStorage, /api/* 호출, 확인창)
   ├─ server-bff.ts           서버 전용 httpOnly 쿠키 JWT 관리 및 자동 갱신
   ├─ insights-ai.ts          집계 지표 기반 AI 소비 코칭 (규칙 폴백)
   ├─ theme.ts                화면 테마(시스템, 다크, 라이트) 저장과 적용
   ├─ api.ts                  브라우저 → /api/predict 호출
   ├─ assistant/              챗봇 진입점과 선택적 LLM 다듬기
   ├─ predict/                예측 진입점, 문장 이해(Gemini·Claude 캐싱), AI 프롬프트와 응답 검증
   └─ api/, bff/              요청 제한, 본문 크기 제한, 토큰 갱신

packages/core/src/            웹과 모바일 앱이 같이 쓰는 순수 로직. `@planny/core/…`로 불러온다
├─ types.ts                ★ 공용 타입 (모듈 사이 약속, server/ DTO와 동기화)
├─ platform.ts             앱 데이터 스토어가 웹·앱에 맡기는 일의 약속 (저장소, 서버 통신, 확인창)
├─ server-payload.ts       일정·거래를 서버 요청 본문으로 바꾸기
├─ forecast.ts             월말 예상 잔액·고정 지출·달별 예산 계산 (돈 계산은 전부 여기)
├─ alerts.ts               예산 경고·임박 일정·고정 지출·미기록 일정 스마트 알림 계산
├─ suggestions.ts          예산 조정 제안 (제외 카테고리 반영)
├─ insights.ts             소비 패턴 분석 (30일/3개월·전월 비교·6개월 추이·예측 정확도)
├─ expense-paste.ts        한국 카드 승인 문자·영수증 붙여넣기 파서 (같은 날 일정 자동 연결)
├─ ics.ts                  구글·애플 캘린더 .ics 가져오기·내보내기
├─ recurrence.ts           반복 일정 전개 (매주·격주·매달)
├─ split.ts                일정 더치페이(N빵) 정산 계산 및 공유 문구 생성
├─ home-summary.ts         홈 요약 (이번 주, 연속 기록, 다가오는 지출, 카테고리별 전망)
├─ csv-import.ts           한국어 카드/은행 내역 CSV 파서·자동 분류·중복 제외
├─ csv-export.ts           엑셀 호환 UTF-8 BOM 지출 내역 CSV 내보내기
├─ backup-json.ts          Zod 검증 기반 JSON 백업/복원
├─ history.ts              AI에 넘길 과거 소비 요약 (일수·예측 편차 보정 포함)
├─ mock-data.ts            샘플 데이터 (오늘 기준으로 생성)
├─ categories.ts, date.ts, format.ts   이름표, 날짜, 금액 표시
├─ assistant/              챗봇의 결정론적 계산 엔진 (원클릭 일정 등록 포함)
└─ predict/                규칙 기반 문장 이해 + 기간/인원/편차 보정 금액 추정
```

## 데이터 흐름

1. `/events/new`에서 일정을 문장으로 입력
2. `lib/api.ts`가 과거 소비 요약(`history.ts`)과 함께 `POST /api/predict` 호출 (외부 AI에는 내부 ID·상세 제목을 뺀 최소 요약만 전송)
3. `predict/index.ts`가 Gemini·Claude(프롬프트 캐싱) 또는 규칙 기반으로 문장을 이해하고, `estimate.ts`가 기간·인원 비례 조정과 예상 대비 실제 편차 보정을 적용해 `EventPrediction`을 만듦
4. `forecast.ts`가 그 예측과 고정 지출·월별 예산·절약 목표를 반영해 월말 예상 잔액을 계산
5. `/chat`과 `/insights`에서도 모든 금액·횟수·날짜는 코드(`assistant/engine.ts`, `insights.ts`)가 먼저 정확히 계산하고, AI 키가 있을 때만 계산된 요약 수치로 자연어 설명을 다듬음
6. 저장하면 `store.tsx`가 `localStorage`에 기록하고, 로그인 상태면 BFF API를 통해 Spring Boot DB에도 동기화

원칙: **AI는 "얼마쯤 들지" 추정과 자연어 설명만 하고, 잔액·초과 금액·지출 합계·평균 같은 계산은 코드(`forecast.ts`, `suggestions.ts`, `assistant/engine.ts`)가 해요.** AI에게 계산을 맡기면 숫자가 틀릴 수 있어서예요.

## 테스트 및 검증

```bash
npm test              # 전체 단위·회귀 테스트
npx tsc --noEmit      # TypeScript 타입 검사
npm run lint          # ESLint
npm run typecheck:core # 공용 로직이 브라우저·Node 전용 기능을 안 쓰는지 검사
npm run build         # Next.js 프로덕션 빌드
```

## 역할 나누기 제안

겹치는 파일이 적도록 "화면 + 그 화면이 쓰는 로직" 단위로 나눴어요.

| | 파트 A: 캘린더·예산 | 파트 B: 일정·AI |
| --- | --- | --- |
| 화면 | `/` (`components/home/`), `/insights`, `/simulate` | `/events/new`, `/events/[id]` (`components/events/`), `/settings`, `/login` |
| 로직 | `forecast.ts`, `suggestions.ts`, `insights.ts`, `home-summary.ts`, `mock-data.ts` | `predict/*`, `app/api/*`, `history.ts`, `api.ts`, `server-bff.ts` |

- `packages/core/src/types.ts`는 양쪽이 다 쓰는 약속이에요. 필드를 바꿀 땐 서로 말하고 같이 맞춰 주세요.
- `components/ui/`, `globals.css`(색상), `lib/theme.ts`(화면 테마)도 함께 쓰는 곳이에요.
- 서버(`server/`)는 `C: 서버` 라벨로 따로 관리해요.

## 개발 규칙

- 브랜치, 커밋 메시지, PR, 라벨 규칙은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있어요.
- 날짜는 `'YYYY-MM-DD'`, 월은 `'YYYY-MM'` 문자열로 다뤄요 (`packages/core/src/date.ts`).
- 색은 hex 대신 토큰 클래스를 써요: `bg-surface`, `bg-surface-2`, `text-ink`, `text-ink-2`, `text-muted`, `bg-primary-fill`, `text-on-primary` 등 (`globals.css`). 다크가 기본이고, 설정에서 테마를 바꾸면 토큰 값만 바뀌어요 (`lib/theme.ts`).
- 예산 상태(여유·빠듯·초과)는 색만으로 보여주지 않고 `StatusBadge`(아이콘 + 글자)를 써요.
- Next.js 16은 예전 버전과 다른 점이 많아요. 헷갈리면 `node_modules/next/dist/docs/`를 먼저 확인해요 (`AGENTS.md` 참고).

## 기술 스택

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Zod · Gemini (`@google/genai`) · Claude (`@anthropic-ai/sdk`) · Tabler 아이콘 (`@tabler/icons-react`) · Wanted Sans 폰트

서버: Java 25, Spring Boot 4.2, PostgreSQL 19, Spring Modulith, OpenTelemetry, Testcontainers

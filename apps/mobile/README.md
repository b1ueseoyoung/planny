# Planny 모바일 앱 (`apps/mobile`)

Expo SDK 58 + Expo Router 기반 iOS · Android 앱입니다. 웹(`src/`)과 별도 의존성 트리를 유지하며, 공용 비즈니스 로직은 `packages/core` (`@planny/core`)를 함께 씁니다.

## 화면

![이번 달 상자: 남는 돈, 치킨으로 바꾼 남는 돈, 예산을 넘긴 달, 밝은 테마](../../docs/images/app-box.jpg)

| 탭 | 화면 | 파일 |
|---|---|---|
| 상자 | 이번 달 예산이 상자 크기예요. 쓴 돈은 물건으로 쌓이고, 앞으로 쓸 돈은 흐리게, 남는 돈은 점선 치킨으로 보여요 | `app/(tabs)/index.tsx`, `src/box/` |
| 달력 | 월·주 달력, 하루 지출과 일정, 다가오는 지출 | `app/(tabs)/calendar.tsx` |
| 일정 넣기 | 문장으로 적으면 얼마나 들지 보여 주고, 이번 달 상자에 떨어뜨려 남는 돈이 어떻게 바뀌는지 먼저 보여 줘요 | `app/(tabs)/add.tsx` |
| 설정 | 한 달 예산과 이름, 화면 밝기, 계정과 AI 크레딧, 기록 관리 | `app/(tabs)/settings.tsx` |
| (일정 상세) | 이 일정에 들 돈과 쓴 돈을 물건으로 보고, 지출을 넣거나 빼고, 일정을 고쳐요 | `app/events/[id].tsx` |
| (쓴 돈 적기) | 쓴 돈을 적고 고치고 지워요. 고른 종류와 가게 이름에 맞는 물건이 상자에 들어가요 | `src/components/ExpenseEditorModal.tsx` |
| (로그인) | 로그인하거나 계정을 만들어요. 이 휴대폰의 기록과 계정의 기록 중 무엇을 남길지 미리 골라요 | `app/auth.tsx` |
| (비밀번호 바꾸기) | 설정에서 열어요. 바꾸면 다른 기기는 로그아웃되고 이 휴대폰은 그대로 써요 | `app/password.tsx` |

![달력 탭, 하루 보기, 일정 상세, 지난 일정(밝은 테마)](../../docs/images/app-calendar-event.jpg)

![일정 넣기: 처음 화면, 예상과 상자, 예산을 넘길 때](../../docs/images/app-add-event.jpg)

![쓴 돈 적기: 금액을 적는 중, 치킨집을 적었을 때, 고치기(밝은 테마)](../../docs/images/app-expense.jpg)

![로그인: 로그인, 계정 만들기, 비밀번호가 틀렸을 때](../../docs/images/app-login.jpg)

![설정: 예산과 계정, 기록 관리, 계정에 저장하지 못했을 때](../../docs/images/app-settings.jpg)

![비밀번호 바꾸기: 설정의 계정 항목, 지금 비밀번호가 틀렸을 때, 바꾼 뒤(밝은 테마)](../../docs/images/app-password.jpg)

### 이번 달 상자는 이렇게 쌓여요

1. `packages/core/src/month-box.ts`가 예산 계산 결과를 물건 목록으로 바꿔요. 그림 넓이는 금액에 비례해요.
2. `src/box/pile.ts`가 물리 엔진(`matter-js`)으로 떨어지고 튀는 움직임을 미리 계산해요. 화면이 멈추지 않게 12ms씩 나눠 계산하고, 재생은 네이티브 애니메이션이 맡아요.
3. 기기에서 '움직임 줄이기'를 켜면 떨어지는 움직임 없이 다 쌓인 모습만 보여요.

물건 그림(`assets/objects/`)은 AI 이미지 생성으로 만들었어요. 그림을 바꾸면 겉모양 좌표(`src/box/object-shapes.ts`)도 함께 바꿔야 해요.

## 실행 방법

```bash
cd apps/mobile
npm install
npx expo start
```

- **실제 기기(iPhone / Android)**: 휴대폰에 **Expo Go** 앱을 설치하고 터미널에 뜬 QR 코드를 스캔하면 바로 열려요. (PC와 휴대폰이 같은 Wi-Fi에 연결되어 있어야 하고, 안 되면 `npx expo start --tunnel`을 써요.)
- **iOS 시뮬레이터**: macOS + Xcode 환경에서 `npm run ios`
- **Android 에뮬레이터**: Android Studio 에뮬레이터 실행 후 `npm run android`

## 환경 변수 (선택)

로그인·동기화와 AI 예측을 켜려면 `apps/mobile/.env.local`에 서버 주소를 넣어요:

```bash
EXPO_PUBLIC_API_URL=http://<PC-로컬-IP>:8080
EXPO_PUBLIC_AI_URL=http://<PC-로컬-IP>:3000
```

- 설정하지 않아도 앱은 기기 전용 모드(SQLite + 기기 내 규칙 기반 예측)로 정상 동작해요.
- 로그인한 사용자만 `EXPO_PUBLIC_AI_URL/api/predict`에 Bearer 토큰으로 AI 예측을 요청하고, 비로그인 사용자는 기기 안에서 규칙 기반으로 예측해요.
- 액세스·리프레시 토큰은 `expo-secure-store`(iOS Keychain / Android Keystore)에만 저장하고, 일정·지출·예산·오프라인 동기화 큐·테마는 `expo-sqlite`(`planny.db`)에 저장해요.
- 로그아웃하면 기기의 토큰과 계정 데이터가 모두 초기화돼요.

## 검사 명령어

```bash
cd apps/mobile
npm run typecheck
npm run lint
npm test
```

## 버전 고정 규칙

- Expo 58은 `react@19.3.0`, `react-native@0.88.2`, `typescript@~6.0.3`을 써요(웹은 `react@19.3.1`, `typescript@^5`).
- `.github/dependabot.yml`에서 Expo 관리 패키지는 자동 업그레이드에서 제외되어 있어요. Expo SDK를 올릴 때는 `npx expo install --fix`로 함께 맞춰요.
- 색상 토큰(`src/theme/colors.ts`)은 이름만 웹 `src/app/globals.css`와 맞춰요. 값은 앱 디자인(이번 달 상자)을 따르고, 글자 대비 4.5:1은 `tests/theme-tokens.test.mjs`가 검사해요.
- 큰 금액 글자는 Bagel Fat One(`src/components/DisplayText.tsx`)이에요. 사용자가 적은 제목이나 본문에는 쓰지 않아요.

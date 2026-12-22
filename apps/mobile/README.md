# Planny 모바일 앱 (`apps/mobile`)

Expo SDK 58 + Expo Router 기반 iOS · Android 앱입니다. 웹(`src/`)과 별도 의존성 트리를 유지하며, 공용 비즈니스 로직은 `packages/core` (`@planny/core`)를 함께 씁니다.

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

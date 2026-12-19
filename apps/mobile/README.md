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

## 검사 명령어

```bash
cd apps/mobile
npm run typecheck
npm run lint
```

## 버전 고정 규칙

- Expo 58은 `react@19.3.0`, `react-native@0.88.2`, `typescript@~6.0.3`을 써요(웹은 `react@19.3.1`, `typescript@^5`).
- `.github/dependabot.yml`에서 Expo 관리 패키지는 자동 업그레이드에서 제외되어 있어요. Expo SDK를 올릴 때는 `npx expo install --fix`로 함께 맞춰요.
- 색상 토큰(`src/theme/colors.ts`)은 웹 `src/app/globals.css`와 이름·값을 1:1로 맞추며, `tests/mobile-theme-tokens.test.ts`로 자동 검증해요.

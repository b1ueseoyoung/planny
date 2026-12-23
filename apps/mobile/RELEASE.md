# Planny 모바일 앱 내부 테스트 배포 가이드 (이슈 #80)

iOS **TestFlight**와 Android **Google Play 내부 테스트**로 두 사람의 휴대폰에 앱을 설치하고 확인하는 절차입니다.
전제 조건: 이슈 #79에 따라 Next(`https://planny.example.com`)와 Spring(`https://api.planny.example.com`)이 HTTPS로 배포돼 있어야 합니다.

---

## 1. 개발자 계정 준비 (사람이 직접 가입·결제)

1. **Apple Developer Program**: https://developer.apple.com/programs/ (연 $99, 신원 확인에 1~2영업일 소요)
   - App Store Connect에서 번들 ID(`com.planny.app` 또는 실제 소유한 도메인 기준 역순 ID)로 새 앱을 등록합니다.
   - 만약 `com.planny.app`이 이미 사용 중이면 `apps/mobile/app.json`의 `ios.bundleIdentifier`와 `android.package`를 고유한 ID(예: `kr.planny.app`)로 바꿔 주세요.
2. **Google Play Console**: https://play.google.com/console/ (최초 1회 $25)
   - 새 앱을 만들고 **내부 테스트(Internal testing)** 트랙에 두 사람의 Google 이메일을 테스터로 추가합니다.
3. **Expo(EAS) 계정**: https://expo.dev (무료 티어로 월간 클라우드 빌드 가능)

---

## 2. 앱 이름 · 아이콘 · 시작 화면 확인

`apps/mobile/app.json`에 아래 항목이 이미 연결돼 있습니다.

- **앱 이름**: `Planny` (`slug: planny`, URL 스킴 `planny://`)
- **아이콘**: `assets/images/icon.png` (iOS/공통), `assets/images/adaptive-icon.png` (Android 적응형 아이콘, 배경 `#6C5CE7`)
- **시작 화면(Splash)**: `assets/images/splash-icon.png` (다크 `#0b0b0c` / 라이트 `#f4f4f1`)
- **수출 규정 면제**: `ios.infoPlist.ITSAppUsesNonExemptEncryption = false` (표준 HTTPS 통신만 사용하므로 TestFlight 업로드마다 수동 입력하지 않아도 됨)

---

## 3. 개인정보 처리방침 URL 등록

Next.js 배포 주소의 `/privacy` 경로(예: `https://planny.example.com/privacy`)에 공개 개인정보 처리방침 페이지가 준비돼 있습니다.

- **App Store Connect → 앱 정보 → 개인정보 처리방침 URL**에 `https://<웹도메인>/privacy` 입력
- **Google Play Console → 앱 콘텐츠 → 개인정보처리방침** 및 **데이터 보안 → 계정 삭제 URL**에 `https://<웹도메인>/privacy` 입력
- 모바일 앱의 **설정 → 앱 정보 → 개인정보 처리방침 보기**에서도 동일한 페이지로 바로 열립니다.

---

## 4. EAS 빌드 · 서명 설정 (서명 키는 저장소에 올리지 않기)

서명 키(`.p8`, `.p12`, `.jks`, `.keystore`, Google 서비스 계정 JSON)는 절대 Git 저장소에 커밋하지 말고 **EAS Managed Credentials**(Expo 암호화 서버 관리)를 사용합니다.

```bash
cd apps/mobile

# 1) EAS CLI 로그인 및 프로젝트 연결 (최초 1회)
npx eas-cli login
npx eas-cli init

# 2) 운영 빌드용 공개 API 주소 등록 (production 환경)
npx eas-cli env:create --environment production --name EXPO_PUBLIC_API_URL --value https://api.planny.example.com --visibility plaintext
npx eas-cli env:create --environment production --name EXPO_PUBLIC_AI_URL --value https://planny.example.com --visibility plaintext
```

### iOS 빌드 & TestFlight 올리기
```bash
cd apps/mobile
npx eas-cli build --platform ios --profile production
npx eas-cli submit --platform ios --profile production --latest
```
- 최초 실행 시 EAS가 Apple 계정으로 Distribution Certificate와 Provisioning Profile을 자동 생성해 EAS 서버에 안전하게 보관합니다.
- 업로드가 끝나면 App Store Connect → TestFlight → **내부 테스트 그룹**에 두 사람의 Apple ID를 추가해 TestFlight 앱에서 설치합니다.

### Android 빌드 & Google Play 내부 테스트 올리기
```bash
cd apps/mobile
npx eas-cli build --platform android --profile production
```
- 최초 실행 시 EAS가 Android Upload Keystore를 생성해 EAS 서버에 보관합니다.
- **첫 번째 AAB 파일은 Google Play Console 웹에서 내부 테스트 트랙에 1회 수동 업로드**한 뒤, 이후부터는 Play Console 서비스 계정 JSON(로컬/EAS 시크릿에만 보관, Git 커밋 금지)을 연결해 아래 명령으로 자동 제출할 수 있습니다.
  ```bash
  npx eas-cli submit --platform android --profile production --latest
  ```

---

## 5. 두 사람의 휴대폰 설치 후 최종 확인 체크리스트

- [ ] **Wi-Fi를 끈 데이터망(LTE/5G)**에서 회원가입·로그인 성공
- [ ] 웹과 모바일 앱에 같은 계정으로 로그인했을 때 **한 달 예산·예상 잔액·주간 지출 합계**가 1원 단위로 일치
- [ ] 비로그인 상태에서 일정 추가 시 **기기 규칙 예측**으로 동작하고, 로그인 상태에서는 **AI 예측**으로 전환
- [ ] 비행기 모드에서 지출/일정 추가 후 온라인 복귀 시 **오프라인 동기화 대기열**이 자동 반영
- [ ] 설정 화면에서 **개인정보 처리방침 보기**, **로그아웃**, **계정 탈퇴**가 정상 동작

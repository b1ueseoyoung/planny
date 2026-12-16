# 협업 규칙

둘이 같이 쓰는 저장소라 꼭 필요한 것만 가볍게 정해 뒀어요.

## 이슈

- 작업을 시작하기 전에 이슈를 먼저 만들어요. 템플릿은 `작업 등록`과 `버그 제보` 두 가지예요.
- 제목과 라벨은 PR과 같아요: `<종류>: <요약>`, 종류 라벨 하나와 파트 라벨 하나.
- PR 본문의 `관련 이슈`에 `closes #이슈번호`를 적으면, PR을 합칠 때 이슈가 같이 닫혀요.

## 브랜치

- `main`은 언제나 실행되는 상태로 두고, `main`에 직접 커밋하지 않아요.
- 작업은 브랜치를 만들어서 해요: `<종류>/<짧은-설명>`
  - 예: `feat/insights-period`, `fix/calendar-overflow`, `docs/ai-role`
- 종류는 아래 커밋 종류와 같아요.

## 커밋 메시지

`<종류>: <무엇을 했는지>` 형식으로, 한국어 한 줄 요약을 써요.

| 종류 | 언제 쓰나 |
| --- | --- |
| `feat` | 새 기능 |
| `fix` | 버그 수정 |
| `design` | 화면이나 스타일만 바꿀 때 |
| `refactor` | 동작은 그대로 두고 코드 구조만 바꿀 때 |
| `docs` | README 같은 문서 |
| `chore` | 설정, 패키지, 빌드 같은 잡일 |

예: `feat: 분석 화면에 기간 선택 추가`, `fix: 달력에서 긴 일정 이름이 칸을 넘치는 문제`

## PR

1. **제목**은 커밋 메시지와 같은 형식이에요: `<종류>: <요약>`
2. **본문**은 PR 템플릿을 채워요. 무엇을 바꿨는지, 왜 바꿨는지, 어떻게 확인했는지, 화면이 바뀌면 스크린샷을 넣어요.
3. **라벨**은 종류 라벨 하나와 파트 라벨 하나를 달아요 (아래 표).
4. 올리기 전에 `npx tsc --noEmit`과 `npm run lint`가 통과하는지 확인해요.
   - 공용 로직(`packages/core/`)을 바꿨으면 `npm run typecheck:core`도 통과해야 해요. 웹과 앱이 같이 쓰는 코드라 브라우저에만 있는 기능을 쓰면 실패해요.
   - 서버(`server/`)를 바꿨으면 `cd server && ./gradlew build`(테스트 포함, Docker 필요)도 통과해야 해요. PR에서 서버 CI가 같은 빌드를 돌려요.
   - 서버 DB 스키마는 `server/src/main/resources/db/migration`에 새 파일(`V2__설명.sql`)을 추가해서 바꿔요. main에 들어간 마이그레이션 파일은 고치지 않아요.
5. `packages/core/src/types.ts`(둘이 같이 쓰는 약속)를 바꾸는 PR은 본문에 꼭 적고, 상대방이 확인한 뒤에 합쳐요.
6. 상대방이 한 번 보고 Approve 하면 **Squash and merge**로 합쳐요. 그러면 `main` 기록이 PR 하나에 커밋 하나로 깔끔하게 남아요.

## AI 코드 리뷰 (Claude)

- PR을 열거나 커밋을 올리면 GitHub Actions에서 Claude가 **자동으로** 리뷰를 달아요 (`.github/workflows/claude-review.yml`). 문제가 있으면 줄마다 코멘트를, 없으면 요약 코멘트를 하나 남겨요.
- 초안(draft) PR, 아주 작은 PR, 이미 Claude 리뷰가 달린 PR은 건너뛰어요. 리뷰는 몇 분 걸리니 **리뷰가 달린 걸 보고 합쳐요.**
- 리뷰 언어와 규칙은 `CLAUDE.md`를 따라요. 저장소 주인의 Claude 구독으로 돌아가요.

## AI 코드 리뷰 (CodeRabbit)

- PR을 올리면 PR에 `@coderabbitai review` 댓글을 달아서 리뷰를 요청해요. CodeRabbit이 남긴 댓글의 "Trigger review"를 체크해도 돼요. 무료로 쓰는 공개 저장소는 스타가 10개 이상이어야 자동으로 리뷰해서, 그 전까지는 직접 요청해야 해요.
- 리뷰는 한국어로 달려요. 설정은 `.coderabbit.yaml`에 있어요. 리뷰 내용이 궁금하면 댓글로 `@coderabbitai`를 불러서 물어볼 수도 있어요.
- CodeRabbit 리뷰는 참고용이에요. 합치기 전 Approve는 서로 한 번씩 해 줘요.

## 라벨

| 라벨 | 뜻 |
| --- | --- |
| `feat` `fix` `design` `refactor` `docs` `chore` | PR 종류 (위 커밋 종류와 같음) |
| `A: 캘린더·예산` | 홈, 분석, 조정 화면과 `forecast`·`suggestions`·`insights`·`mock-data` |
| `B: 일정·AI` | 일정 추가, 설정 화면과 `predict`·`api/predict`·`history` |
| `C: 서버` | `server/` 폴더: API 서버, DB, 배포 |

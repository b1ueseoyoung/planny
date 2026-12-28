import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";

export const metadata: Metadata = {
  title: "개인정보 처리방침",
  description: "Planny 서비스의 개인정보 수집·이용·보관 및 계정 삭제 안내",
};

const EFFECTIVE_DATE = "2026년 12월 23일";

/** Apple App Store(TestFlight) · Google Play 심사 및 사용자 안내용 공개 개인정보 처리방침 */
export default function PrivacyPage() {
  return (
    <>
      <PageHeader
        title="개인정보 처리방침"
        subtitle={`시행일: ${EFFECTIVE_DATE}`}
      />
      <article className="space-y-4 px-5 pb-10 text-sm leading-relaxed text-ink-2">
        <section className="space-y-2 rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-ink">1. 수집하는 정보</h2>
          <p>
            Planny는 일정과 예산을 함께 관리하는 서비스로, 로그인 여부에 따라 정보를 최소한으로 처리합니다.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-ink">로그인하지 않은 경우:</strong> 이름, 한 달 예산, 하루 생활비 기준,
              일정, 지출 기록은 사용자 기기 내부(웹 브라우저 localStorage 또는 모바일 앱 SQLite)에만 저장되며
              Planny 서버나 외부 AI로 전송되지 않습니다.
            </li>
            <li>
              <strong className="text-ink">회원가입·로그인한 경우:</strong> 이메일 주소, 비밀번호(단방향 해시로만 저장),
              표시 이름, 한 달 예산, 보조 설정(고정 지출·월별 예산·목표·하루 생활비 기준), 일정·예상 지출 항목,
              거래(지출) 기록을 서버에 저장하여 기기 간 동기화에 사용합니다.
            </li>
            <li>
              <strong className="text-ink">AI 기능 사용량 관리(로그인 계정):</strong> 공정한 서비스 이용과
              월간 AI 크레딧·일일 호출 한도 관리를 위해 AI 기능 종류, 차감 크레딧, 사용 일시를 서버 DB에 기록합니다.
            </li>
            <li>
              <strong className="text-ink">보안 기록:</strong> 계정 도용을 막기 위해 가입, 로그인 성공과 실패, 로그인
              차단처럼 계정 보안과 관련된 일이 일어난 시각과 접속 주소(IP)를 서버 DB에 기록합니다. IPv6 주소는
              앞부분(/64)만 남깁니다.
            </li>
          </ul>
        </section>

        <section className="space-y-2 rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-ink">2. 정보의 이용 목적</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>월간·주간 예상 잔액 계산 및 일정별 예상·실제 지출 비교 제공</li>
            <li>웹과 모바일 앱 간 동일 계정 데이터 동기화 및 오프라인 변경 재전송</li>
            <li>로그인 계정의 AI 크레딧 및 일일 호출 한도 관리</li>
            <li>로그인 상태 유지, 토큰 재발급 및 비정상 접속(무차별 로그인 시도 등) 차단</li>
          </ul>
        </section>

        <section className="space-y-2 rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-ink">3. AI 예측·질문·코칭 기능과 외부 전송 범위</h2>
          <p>
            로그인한 사용자가 아래 AI 기능을 실행할 때, 기능 수행에 필요한 최소 범위의 입력 또는 집계 요약만
            Planny 서버를 거쳐 외부 AI 모델 제공자(OpenAI, Google Gemini 또는 Anthropic Claude API)로
            전달될 수 있습니다.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-ink">일정 예상 지출 AI 예측:</strong> 입력한 일정 문장, 날짜 및 카테고리별
              평균 소비 요약
            </li>
            <li>
              <strong className="text-ink">AI 소비·일정 질문(챗):</strong> 입력한 질문, 최근 대화 문맥 및
              코드로 계산된 예산·소비 요약(원본 거래 내역 전체는 외부 AI 모델에 전달하지 않습니다)
            </li>
            <li>
              <strong className="text-ink">AI 소비 코칭 요약:</strong> 기간별 합계, 전월 비교, 상위 카테고리 비율 등
              집계 지표 요약
            </li>
            <li>
              <strong className="text-ink">결제 문자 보조 추출 · 영수증 인식:</strong> 사용자가 직접 붙여넣거나
              촬영·선택해 요청한 문자·영수증 사진(영수증 사진은 지출 항목 추출에만 메모리에서 일시적으로 사용되며
              Planny 서버나 DB에 저장하지 않습니다)
            </li>
            <li>이메일, 비밀번호, 계정 식별자(ID)는 외부 AI 제공자로 전송하지 않습니다.</li>
            <li>
              로그인하지 않은 사용자는 모든 예측·질문·요약·문자 정리를 기기 내부의 규칙 엔진으로만 처리하며,
              외부 AI나 Planny 서버로 데이터를 전송하지 않습니다.
            </li>
          </ul>
        </section>

        <section className="space-y-2 rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-ink">4. 보관 기간 및 계정·데이터 삭제</h2>
          <p>
            회원 정보와 일정·지출 기록, AI 사용량 기록은 계정이 유지되는 동안 보관되며, 사용자가 탈퇴하면 즉시 영구
            삭제됩니다.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-ink">보안 기록:</strong> 접속 주소가 든 보안 기록은 90일 동안 보관한 뒤
              삭제하며, 그 전에 탈퇴하면 계정과 연결된 기록을 바로 삭제합니다.
            </li>
            <li>
              <strong className="text-ink">계정 탈퇴 방법:</strong> 웹 또는 모바일 앱의{" "}
              <Link href="/settings" className="font-medium text-primary underline underline-offset-2">
                설정
              </Link>{" "}
              화면에서 <strong>계정 탈퇴</strong>를 실행하면 서버에 저장된 계정, 발급 토큰, 보안 기록, AI 사용량
              기록, 일정, 지출 데이터가 즉시 삭제됩니다.
            </li>
            <li>
              <strong className="text-ink">기기 데이터 삭제:</strong> 비로그인 상태의 기록은 설정의 기록 비우기
              또는 앱 삭제·브라우저 저장소 삭제로 바로 제거할 수 있습니다.
            </li>
          </ul>
        </section>

        <section className="space-y-2 rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-ink">5. 보안 조치</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>모든 외부 통신은 HTTPS(TLS) 암호화를 사용합니다.</li>
            <li>비밀번호는 평문으로 보관하지 않으며 안전한 해시 알고리즘으로 저장합니다.</li>
            <li>
              가입하거나 비밀번호를 바꿀 때 새 비밀번호가 다른 서비스에서 유출된 적이 있는지 외부 서비스(Have I Been
              Pwned)로 확인합니다. 비밀번호와 이메일은 보내지 않고, 비밀번호를 해시로 바꾼 값의 앞 5자리만 보냅니다.
            </li>
            <li>
              웹 인증 토큰은 브라우저 스크립트에서 접근할 수 없는 httpOnly 쿠키에, 모바일 인증 토큰은 기기 보안
              저장소(iOS Keychain / Android Keystore)에 분리 보관합니다.
            </li>
            <li>비밀번호, 토큰, 이메일 등 민감한 정보는 서버·앱 로그에 기록하지 않습니다.</li>
          </ul>
        </section>

        <section className="space-y-2 rounded-2xl border border-line bg-surface p-5">
          <h2 className="text-base font-semibold text-ink">6. 문의 및 방침 변경</h2>
          <p>
            개인정보 처리와 관련한 문의나 삭제 요청은 Planny GitHub 저장소 이슈 또는 서비스 운영자 안내 채널을
            통해 접수할 수 있습니다. 법령이나 서비스 변경으로 본 방침이 수정될 경우 이 페이지에 시행일과 함께
            안내합니다.
          </p>
        </section>
      </article>
    </>
  );
}

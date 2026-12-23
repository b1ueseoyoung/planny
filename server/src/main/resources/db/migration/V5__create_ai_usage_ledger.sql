-- 계정별 AI 크레딧(월 30회)과 일정 예상 일일 한도(20회/일)를 추적하는 원장.
-- 실제 AI 호출 직전에 한 건을 적고, AI 호출이 실패해 규칙으로 대체되면 refunded_at을 채워 환불한다.
-- 탈퇴하면 users 삭제와 함께 모두 지워진다(ON DELETE CASCADE).
CREATE TABLE ai_usage_events (
    id            uuid        PRIMARY KEY,
    user_id       uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    feature       text        NOT NULL,
    cost          integer     NOT NULL CHECK (cost >= 0),
    billing_month text        NOT NULL,
    usage_date    date        NOT NULL,
    created_at    timestamptz NOT NULL,
    refunded_at   timestamptz,
    CONSTRAINT ai_usage_events_feature_check
        CHECK (feature IN ('chat', 'insights', 'receipt', 'parse_expense', 'predict'))
);

CREATE INDEX ai_usage_events_user_month_idx
    ON ai_usage_events (user_id, billing_month)
    WHERE refunded_at IS NULL;

CREATE INDEX ai_usage_events_user_date_feature_idx
    ON ai_usage_events (user_id, usage_date, feature)
    WHERE refunded_at IS NULL;

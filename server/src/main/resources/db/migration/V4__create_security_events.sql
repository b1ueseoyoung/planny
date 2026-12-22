-- 로그인 실패, 계정 잠금, 토큰 탈취 의심 같은 보안 기록. 앱은 추가와 오래된 기록 삭제만 한다.
-- 이메일은 남기지 않는다. 없는 이메일로 로그인한 실패는 user_id가 비어 있다.
CREATE TABLE security_events (
    id             uuid        PRIMARY KEY,
    occurred_at    timestamptz NOT NULL,
    event_type     text        NOT NULL,
    -- 탈퇴하면 접속 주소가 든 기록도 함께 지운다
    user_id        uuid        REFERENCES users (id) ON DELETE CASCADE,
    -- 요청을 보낸 주소. IPv6는 /64까지만 남긴다
    client_address text        NOT NULL,
    CONSTRAINT security_events_event_type_check
        CHECK (event_type IN ('signed_up', 'login_succeeded', 'login_failed', 'account_locked',
                              'login_rate_limited', 'signup_rate_limited', 'refresh_token_reused'))
);

CREATE INDEX security_events_user_id_occurred_at_idx ON security_events (user_id, occurred_at);
CREATE INDEX security_events_occurred_at_idx ON security_events (occurred_at);

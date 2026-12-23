-- 비밀번호 바꾸기 기록을 더한다.
ALTER TABLE security_events
    DROP CONSTRAINT security_events_event_type_check,
    ADD CONSTRAINT security_events_event_type_check
        CHECK (event_type IN ('signed_up', 'login_succeeded', 'login_failed', 'account_locked',
                              'login_rate_limited', 'signup_rate_limited', 'refresh_token_reused',
                              'password_changed', 'password_change_failed'));

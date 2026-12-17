-- 토큰 갱신 응답을 놓친 클라이언트가 짧은 유예 시간 안에 같은 토큰으로 다시 요청할 때
-- 직전에 발급한 후속 토큰이 아직 쓰이지 않았는지 확인하기 위해 후속 토큰 id를 기록한다.
ALTER TABLE refresh_tokens
    ADD COLUMN replaced_by uuid REFERENCES refresh_tokens (id) ON DELETE SET NULL;

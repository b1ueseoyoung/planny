-- 만료된 리프레시 토큰을 매일 한꺼번에 지울 때 쓴다.
CREATE INDEX refresh_tokens_expires_at_idx ON refresh_tokens (expires_at);
-- 토큰을 지울 때마다 PostgreSQL이 이 토큰을 가리키는 행을 찾는다. 색인이 없으면 한 건마다 표 전체를 읽는다.
CREATE INDEX refresh_tokens_replaced_by_idx ON refresh_tokens (replaced_by) WHERE replaced_by IS NOT NULL;

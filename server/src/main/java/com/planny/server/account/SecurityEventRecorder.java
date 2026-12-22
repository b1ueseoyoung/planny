package com.planny.server.account;

import com.planny.server.shared.UuidV7;
import java.sql.Types;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 보안 기록을 로그와 DB에 남긴다.
 *
 * <p>로그에는 종류, 사용자 id, 기록 id만 남기고 접속 주소는 DB에만 둔다. 로그는 어디에 얼마나 보관될지
 * 서버가 정할 수 없어서, 주소가 필요하면 기록 id로 DB에서 찾는다. 이메일은 어느 쪽에도 남기지 않는다.
 *
 * <p>기록에 실패해도 로그인 같은 원래 요청은 그대로 끝나야 해서 예외를 밖으로 던지지 않는다.
 * PostgreSQL은 문장 하나가 실패하면 트랜잭션 전체를 되돌리므로, 다른 트랜잭션 안에서 부르지 않는다.
 */
@Component
class SecurityEventRecorder {

    private static final Logger log = LoggerFactory.getLogger(SecurityEventRecorder.class);

    private final JdbcClient jdbc;

    private final Clock clock;

    SecurityEventRecorder(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /**
     * @param userId 누구의 기록인지. 없는 이메일로 로그인한 경우처럼 모르면 null
     * @param clientAddress {@link ClientAddressResolver}가 정리한 주소
     */
    void record(SecurityEventType type, @Nullable UUID userId, String clientAddress) {
        UUID id = UuidV7.generate();
        log.atLevel(type.level())
                .addKeyValue("event.kind", "event")
                .addKeyValue("event.action", type.code())
                .addKeyValue("event.id", id)
                .addKeyValue("user.id", userId)
                .log("보안 기록: {} eventId={} userId={}", type.code(), id, userId);
        try {
            jdbc.sql("""
                    INSERT INTO security_events (id, occurred_at, event_type, user_id, client_address)
                    VALUES (:id, :occurredAt, :type, :userId, :clientAddress)""")
                    .param("id", id)
                    .param("occurredAt", clock.instant().atOffset(ZoneOffset.UTC))
                    .param("type", type.code())
                    .param("userId", userId, Types.OTHER)
                    .param("clientAddress", clientAddress)
                    .update();
        }
        catch (DataAccessException ex) {
            log.error("보안 기록을 DB에 저장하지 못했습니다. eventId={}", id, ex);
        }
    }

    /** 이 시각보다 오래된 기록을 지우고 지운 수를 돌려준다. */
    int deleteBefore(Instant cutoff) {
        return jdbc.sql("DELETE FROM security_events WHERE occurred_at < :cutoff")
                .param("cutoff", cutoff.atOffset(ZoneOffset.UTC))
                .update();
    }
}

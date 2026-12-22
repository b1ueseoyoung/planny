package com.planny.server.account;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** 보관 기간이 지난 보안 기록을 매일 지운다. 서버가 여러 대라 겹쳐 돌아도 결과는 같다. */
@Component
class SecurityEventCleanup {

    private static final Logger log = LoggerFactory.getLogger(SecurityEventCleanup.class);

    private final SecurityEventRecorder events;

    private final SecurityEventProperties properties;

    private final Clock clock;

    SecurityEventCleanup(SecurityEventRecorder events, SecurityEventProperties properties, Clock clock) {
        this.events = events;
        this.properties = properties;
        this.clock = clock;
    }

    @Scheduled(cron = "0 30 4 * * *", zone = "Asia/Seoul")
    void deleteExpired() {
        int deleted = events.deleteBefore(clock.instant().minus(properties.retention()));
        if (deleted > 0) {
            log.info("보관 기간이 지난 보안 기록 {}건을 지웠습니다.", deleted);
        }
    }
}

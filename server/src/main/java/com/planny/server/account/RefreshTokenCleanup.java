package com.planny.server.account;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 만료된 리프레시 토큰을 매일 지운다. 다시 로그인하지 않는 사용자의 토큰은 이때만 지워진다.
 * 서버가 여러 대라 겹쳐 돌아도 결과는 같다.
 */
@Component
class RefreshTokenCleanup {

    private static final Logger log = LoggerFactory.getLogger(RefreshTokenCleanup.class);

    private final RefreshTokenService tokens;

    RefreshTokenCleanup(RefreshTokenService tokens) {
        this.tokens = tokens;
    }

    @Scheduled(cron = "0 40 4 * * *", zone = "Asia/Seoul")
    void deleteExpired() {
        int deleted = tokens.deleteExpired();
        if (deleted > 0) {
            log.info("만료된 리프레시 토큰 {}건을 지웠습니다.", deleted);
        }
    }
}

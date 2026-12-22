package com.planny.server.account;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * @param retention 보안 기록을 보관하는 기간. 지나면 매일 새벽에 지운다
 */
@ConfigurationProperties("planny.security-events")
record SecurityEventProperties(@DefaultValue("90d") Duration retention) {

    SecurityEventProperties {
        if (retention.isZero() || retention.isNegative()) {
            throw new IllegalArgumentException("보안 기록 보관 기간은 0보다 커야 합니다.");
        }
    }
}

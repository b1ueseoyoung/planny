package com.planny.server.account;

import com.planny.server.shared.ApiException;
import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * 주소(IP)별 로그인·가입 요청 횟수를 제한한다.
 *
 * <p>서버 한 대의 메모리에 고정 창 방식으로 센다(서버를 여러 대로 늘리면 Redis 같은 공용 저장소로 옮겨야 한다).
 * 키 상한에 닿으면 먼저 지난 항목을 치우고, 그래도 가득 차 있으면 기존 기록을 밀어내지 않고 새 주소를
 * 공용 넘침 칸 하나로 묶어서 센다(가짜 주소를 대량으로 보내 다른 주소의 기록을 밀어내는 공격을 막는다).
 */
@Component
class AuthIpRateLimiter {

    private final FixedWindowLimiter loginLimiter;

    private final FixedWindowLimiter signupLimiter;

    AuthIpRateLimiter(AuthRateLimitProperties properties, Clock clock) {
        this.loginLimiter = new FixedWindowLimiter(
                properties.loginMaxRequests(), properties.loginWindow(), properties.maxKeys(), clock);
        this.signupLimiter = new FixedWindowLimiter(
                properties.signupMaxRequests(), properties.signupWindow(), properties.maxKeys(), clock);
    }

    void checkLogin(String clientAddress) {
        enforce(loginLimiter, clientAddress);
    }

    void checkSignup(String clientAddress) {
        enforce(signupLimiter, clientAddress);
    }

    private static void enforce(FixedWindowLimiter limiter, String clientAddress) {
        long retryAfterSec = limiter.check(clientAddress);
        if (retryAfterSec > 0) {
            var ex = new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_REQUESTS",
                    "요청이 너무 많습니다. 잠시 뒤에 다시 시도해 주세요.");
            ex.getHeaders().set(HttpHeaders.RETRY_AFTER, Long.toString(retryAfterSec));
            throw ex;
        }
    }

    private static final class FixedWindowLimiter {

        /** 주소 키와 겹치지 않도록 공백을 넣은 공용 넘침 칸 */
        private static final String OVERFLOW_KEY = " overflow";

        private final int limit;

        private final long windowMillis;

        private final int maxKeys;

        private final Clock clock;

        private final Map<String, WindowEntry> entries = new HashMap<>();

        private long lastSweepMillis;

        private FixedWindowLimiter(int limit, Duration window, int maxKeys, Clock clock) {
            this.limit = limit;
            this.windowMillis = window.toMillis();
            this.maxKeys = maxKeys;
            this.clock = clock;
            this.lastSweepMillis = clock.millis();
        }

        /** 허용이면 0, 한도 초과면 다시 시도해도 되는 시점까지 남은 초(1 이상)를 돌려준다. */
        synchronized long check(String key) {
            long now = clock.millis();
            if (now - lastSweepMillis >= windowMillis) {
                sweep(now);
            }

            String slot = key;
            WindowEntry entry = entries.get(slot);
            if (entry == null && isFull()) {
                sweep(now);
                if (isFull()) {
                    slot = OVERFLOW_KEY;
                    entry = entries.get(slot);
                }
            }

            if (entry == null || entry.resetAtMillis <= now) {
                entry = new WindowEntry(0, now + windowMillis);
                entries.put(slot, entry);
            }
            if (entry.count >= limit) {
                long remainingMillis = Math.max(1L, entry.resetAtMillis - now);
                return Math.max(1L, (remainingMillis + 999L) / 1000L);
            }
            entry.count++;
            return 0L;
        }

        private boolean isFull() {
            return entries.size() - (entries.containsKey(OVERFLOW_KEY) ? 1 : 0) >= maxKeys;
        }

        private void sweep(long now) {
            Iterator<Map.Entry<String, WindowEntry>> it = entries.entrySet().iterator();
            while (it.hasNext()) {
                if (it.next().getValue().resetAtMillis <= now) {
                    it.remove();
                }
            }
            lastSweepMillis = now;
        }
    }

    private static final class WindowEntry {

        private int count;

        private final long resetAtMillis;

        private WindowEntry(int count, long resetAtMillis) {
            this.count = count;
            this.resetAtMillis = resetAtMillis;
        }
    }
}

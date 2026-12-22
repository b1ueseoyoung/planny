package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.planny.server.MutableClock;
import com.planny.server.shared.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;

class AuthIpRateLimiterTests {

    private final MutableClock clock = new MutableClock(Instant.parse("2026-12-17T00:00:00Z"));

    private final SecurityEventRecorder securityEvents = mock(SecurityEventRecorder.class);

    @Test
    void propertiesHaveDocumentedDefaultsWhenNotConfigured() {
        var auth = new Binder(new MapConfigurationPropertySource(Map.of()))
                .bindOrCreate("planny.auth", AuthProperties.class);
        assertThat(auth.refreshRetryGrace()).isEqualTo(Duration.ofSeconds(30));

        var rateLimit = new Binder(new MapConfigurationPropertySource(Map.of()))
                .bindOrCreate("planny.auth.rate-limit", AuthRateLimitProperties.class);
        assertThat(rateLimit.loginMaxRequests()).isEqualTo(30);
        assertThat(rateLimit.loginWindow()).isEqualTo(Duration.ofMinutes(15));
        assertThat(rateLimit.signupMaxRequests()).isEqualTo(10);
        assertThat(rateLimit.signupWindow()).isEqualTo(Duration.ofHours(1));
        assertThat(rateLimit.maxKeys()).isEqualTo(10_000);
        assertThat(rateLimit.bffSecret()).isEmpty();
        assertThat(rateLimit.trustedProxies()).isEmpty();
    }

    @Test
    void blocksAfterLimitAndResetsWhenWindowPasses() {
        var limiter = new AuthIpRateLimiter(
                new AuthRateLimitProperties(2, Duration.ofMinutes(1), 1, Duration.ofMinutes(5), 10, "", List.of()),
                securityEvents, clock);

        limiter.checkLogin("203.0.113.1");
        limiter.checkLogin("203.0.113.1");
        clock.advance(Duration.ofSeconds(10));

        assertThatThrownBy(() -> limiter.checkLogin("203.0.113.1"))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getBody().getProperties()).containsEntry("code", "TOO_MANY_REQUESTS");
                    assertThat(ex.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("50");
                });

        // 다른 주소와 가입 제한은 독립적으로 센다
        assertThatCode(() -> limiter.checkLogin("203.0.113.2")).doesNotThrowAnyException();
        assertThatCode(() -> limiter.checkSignup("203.0.113.1")).doesNotThrowAnyException();
        assertThatThrownBy(() -> limiter.checkSignup("203.0.113.1")).isInstanceOf(ApiException.class);

        // 창이 지나면 다시 허용된다
        clock.advance(Duration.ofSeconds(50));
        assertThatCode(() -> limiter.checkLogin("203.0.113.1")).doesNotThrowAnyException();
    }

    @Test
    void doesNotEvictExistingEntriesWhenKeyLimitIsReached() {
        var limiter = new AuthIpRateLimiter(
                new AuthRateLimitProperties(1, Duration.ofMinutes(1), 1, Duration.ofMinutes(1), 2, "", List.of()),
                securityEvents, clock);

        limiter.checkLogin("203.0.113.1");
        limiter.checkLogin("203.0.113.2");

        // 상한 밖의 새 주소가 몰려도 기존 주소 기록은 밀려나지 않고, 새 주소들은 넘침 칸을 같이 쓴다
        limiter.checkLogin("203.0.113.3");
        assertThatThrownBy(() -> limiter.checkLogin("203.0.113.4")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> limiter.checkLogin("203.0.113.1")).isInstanceOf(ApiException.class);

        // 창이 지나면 만료 항목이 정리돼 다시 새 주소를 기억할 수 있다
        clock.advance(Duration.ofMinutes(1));
        assertThatCode(() -> limiter.checkLogin("203.0.113.5")).doesNotThrowAnyException();
        assertThatCode(() -> limiter.checkLogin("203.0.113.6")).doesNotThrowAnyException();
    }

    @Test
    void recordsOnlyTheFirstBlockInEachWindow() {
        var limiter = new AuthIpRateLimiter(
                new AuthRateLimitProperties(1, Duration.ofMinutes(1), 1, Duration.ofMinutes(5), 10, "", List.of()),
                securityEvents, clock);
        limiter.checkLogin("203.0.113.7");
        verify(securityEvents, never()).record(any(), any(), anyString());

        for (int i = 0; i < 20; i++) {
            assertThatThrownBy(() -> limiter.checkLogin("203.0.113.7")).isInstanceOf(ApiException.class);
        }
        verify(securityEvents, times(1)).record(SecurityEventType.LOGIN_RATE_LIMITED, null, "203.0.113.7");

        // 집계 창이 바뀐 뒤 다시 막히면 새로 한 번 남긴다
        clock.advance(Duration.ofMinutes(1));
        limiter.checkLogin("203.0.113.7");
        assertThatThrownBy(() -> limiter.checkLogin("203.0.113.7")).isInstanceOf(ApiException.class);
        verify(securityEvents, times(2)).record(SecurityEventType.LOGIN_RATE_LIMITED, null, "203.0.113.7");
    }
}

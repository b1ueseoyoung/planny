package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.planny.server.MutableClock;
import com.planny.server.shared.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;

class LoginAttemptLimiterTests {

    private static final String EMAIL = "me@example.com";

    private final MutableClock clock = new MutableClock(Instant.parse("2026-11-25T12:00:00Z"));

    private final LoginAttemptLimiter limiter = new LoginAttemptLimiter(
            new AuthProperties(Duration.ofDays(30), Duration.ofSeconds(30), 5, Duration.ofMinutes(5),
                    Duration.ofMinutes(15), Duration.ofSeconds(5)), clock);

    @Test
    void allowsUpToFourFailures() {
        failTimes(4);

        assertThatCode(() -> limiter.begin(EMAIL)).doesNotThrowAnyException();
    }

    @Test
    void locksForFiveMinutesAfterFifthFailure() {
        failTimes(5);
        clock.advance(Duration.ofSeconds(10));

        assertThatThrownBy(() -> limiter.begin(EMAIL))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("290");
                    assertThat(ex.getBody().getDetail()).contains("5분 뒤에");
                });

        clock.advance(Duration.ofMinutes(5));
        assertThatCode(() -> limiter.begin(EMAIL)).doesNotThrowAnyException();
    }

    @Test
    void keepsLockingWhileFailuresContinue() {
        failTimes(5);
        clock.advance(Duration.ofMinutes(5));

        fail();

        assertThatThrownBy(() -> limiter.begin(EMAIL)).isInstanceOf(ApiException.class);
    }

    @Test
    void successResetsCount() {
        failTimes(4);
        limiter.recordSuccess(EMAIL);
        failTimes(4);

        assertThatCode(() -> limiter.begin(EMAIL)).doesNotThrowAnyException();
    }

    @Test
    void countStartsOverAfterQuietWindow() {
        failTimes(4);
        clock.advance(Duration.ofMinutes(16));
        fail();

        assertThatCode(() -> limiter.begin(EMAIL)).doesNotThrowAnyException();
    }

    @Test
    void otherEmailsAreNotAffected() {
        failTimes(5);

        assertThatCode(() -> limiter.begin("other@example.com")).doesNotThrowAnyException();
    }

    /** 시도 하나를 잡고 틀린 것으로 확정한다 */
    private void fail() {
        limiter.begin(EMAIL);
        limiter.recordFailure(EMAIL);
    }

    private void failTimes(int times) {
        for (int i = 0; i < times; i++) {
            fail();
        }
    }

    @Test
    void successOnFifthAttemptAfterFourFailures() {
        failTimes(4);

        limiter.begin(EMAIL);
        limiter.recordSuccess(EMAIL);

        failTimes(4);
        assertThatCode(() -> limiter.begin(EMAIL)).doesNotThrowAnyException();
    }

    @Test
    void rejectsAttemptsBeyondLimitWhileOthersAreInProgress() {
        failTimes(3);
        limiter.begin(EMAIL);
        limiter.begin(EMAIL);

        // 확인 중인 두 시도가 모두 틀리면 한도에 닿으므로 세 번째는 받지 않는다. 잠긴 건 아니라서 짧게 기다리게 한다
        assertThatThrownBy(() -> limiter.begin(EMAIL))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                    assertThat(ex.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("1");
                });
    }

    @Test
    void releasedAttemptDoesNotCountAsFailure() {
        failTimes(4);
        limiter.begin(EMAIL);
        limiter.release(EMAIL);

        // 서버 사정으로 끝난 시도는 없던 일이라 다음 시도가 가능하다
        assertThatCode(() -> limiter.begin(EMAIL)).doesNotThrowAnyException();
        limiter.release(EMAIL);
        limiter.begin(EMAIL);
        limiter.recordFailure(EMAIL);
        assertThatThrownBy(() -> limiter.begin(EMAIL)).isInstanceOf(ApiException.class);
    }

    @Test
    void allowsOnlyOneAttemptAfterLockExpires() {
        failTimes(5);
        clock.advance(Duration.ofMinutes(5));

        limiter.begin(EMAIL);

        assertThatThrownBy(() -> limiter.begin(EMAIL)).isInstanceOf(ApiException.class);
    }

    @Test
    void concurrentAttemptsNeverExceedLimit() throws Exception {
        int requests = 50;
        var ready = new CountDownLatch(requests);
        var start = new CountDownLatch(1);
        var accepted = new AtomicInteger();
        var rejected = new AtomicInteger();
        try (var executor = Executors.newFixedThreadPool(requests)) {
            List<Future<?>> tasks = new ArrayList<>();
            for (int i = 0; i < requests; i++) {
                tasks.add(executor.submit(() -> {
                    ready.countDown();
                    start.await();
                    try {
                        limiter.begin(EMAIL);
                        accepted.incrementAndGet();
                        // 느린 해시 계산 흉내. 이 사이에 다른 요청이 몰려온다
                        Thread.sleep(50);
                        limiter.recordFailure(EMAIL);
                    }
                    catch (ApiException ex) {
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
                        assertThat(ex.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).matches("\\d+");
                        rejected.incrementAndGet();
                    }
                    return null;
                }));
            }
            ready.await();
            start.countDown();
            for (Future<?> task : tasks) {
                task.get(10, TimeUnit.SECONDS);
            }
        }

        assertThat(accepted.get()).isEqualTo(5);
        assertThat(rejected.get()).isEqualTo(requests - 5);
    }
}

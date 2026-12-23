package com.planny.server.account;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.planny.server.shared.ApiException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.TimeUnit;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * 같은 이메일로 로그인에 연달아 실패하면 잠시 막아서 비밀번호를 하나씩 맞혀 보는 공격을 늦춘다.
 * 비밀번호를 바꿀 때 지금 비밀번호를 틀린 것도 함께 센다.
 * 서버 한 대의 메모리에 센다. 서버를 여러 대로 늘리면 Redis 같은 공용 저장소로 옮겨야 한다.
 *
 * <p>비밀번호 확인(Argon2)은 느려서, 확인한 뒤에 세면 그 사이에 몰려온 요청이 모두 통과한다.
 * 그래서 확인하기 전에 {@link #begin}으로 시도 한 번을 먼저 잡아 두고, 결과가 나오면
 * {@link #recordFailure}, {@link #recordSuccess}, {@link #release} 중 하나로 반드시 끝낸다.
 */
@Component
class LoginAttemptLimiter {

    private final AuthProperties properties;

    private final Clock clock;

    /** 이메일별 시도 기록. 서로 다른 이메일을 계속 보내도 메모리가 무한히 늘지 않게 크기를 제한한다. */
    private final Cache<String, Attempts> attempts;

    LoginAttemptLimiter(AuthProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
        this.attempts = Caffeine.newBuilder()
                .maximumSize(100_000)
                .expireAfterWrite(properties.loginFailureWindow())
                .ticker(() -> TimeUnit.MILLISECONDS.toNanos(clock.millis()))
                .build();
    }

    /**
     * 비밀번호를 확인하기 전에 시도 한 번을 원자적으로 잡는다. 막힌 상태이거나, 지금 확인 중인 시도가
     * 모두 틀려도 한도를 넘지 않는 만큼만 허용한다. 못 잡으면 429 Too Many Requests와 Retry-After(초)로 답한다.
     */
    void begin(String email) {
        Instant now = clock.instant();
        attempts.asMap().compute(email, (key, recorded) -> {
            Attempts current = recorded == null ? Attempts.NONE : recorded;
            Duration remaining = current.remainingLockAt(now);
            if (remaining != null) {
                throw tooManyAttempts(remaining);
            }
            // 잠금이 풀린 직후에는 4번 실패한 것과 같게 보고 한 번만 더 허용한다
            int counted = Math.min(current.count(), properties.maxLoginFailures() - 1);
            if (counted + current.inFlight() >= properties.maxLoginFailures()) {
                throw attemptsInProgress();
            }
            return new Attempts(current.count(), current.lockedUntil(), current.inFlight() + 1);
        });
    }

    /** 비밀번호가 틀렸을 때. 잡아 둔 시도를 실패로 확정하고, 이번 실패로 로그인이 막혔으면 true를 돌려준다. */
    boolean recordFailure(String email) {
        Instant now = clock.instant();
        Attempts updated = attempts.asMap().compute(email, (key, recorded) -> {
            Attempts current = recorded == null ? Attempts.NONE : recorded;
            int count = current.count() + 1;
            Instant lockedUntil = count >= properties.maxLoginFailures()
                    ? now.plus(properties.loginLockDuration()) : current.lockedUntil();
            return new Attempts(count, lockedUntil, Math.max(0, current.inFlight() - 1));
        });
        return updated.count() >= properties.maxLoginFailures();
    }

    /** 로그인에 성공했을 때. 실패 횟수를 지운다. 아직 확인 중인 다른 시도는 그대로 둔다. */
    void recordSuccess(String email) {
        attempts.asMap().computeIfPresent(email, (key, recorded) -> {
            int inFlight = Math.max(0, recorded.inFlight() - 1);
            return inFlight == 0 ? null : new Attempts(0, null, inFlight);
        });
    }

    /** 비밀번호가 틀린 게 아닌 이유(서버 사정, DB 오류 등)로 끝났을 때. 잡아 둔 시도를 없던 일로 돌린다. */
    void release(String email) {
        attempts.asMap().computeIfPresent(email, (key, recorded) -> {
            int inFlight = Math.max(0, recorded.inFlight() - 1);
            if (inFlight == 0 && recorded.count() == 0) {
                return null;
            }
            return new Attempts(recorded.count(), recorded.lockedUntil(), inFlight);
        });
    }

    private static ApiException tooManyAttempts(Duration remaining) {
        long seconds = Math.max(1, (remaining.toMillis() + 999) / 1000);
        long minutes = (seconds + 59) / 60;
        var ex = new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_LOGIN_ATTEMPTS",
                "비밀번호를 여러 번 틀려서 잠시 막았습니다. " + minutes + "분 뒤에 다시 시도해 주세요.");
        ex.getHeaders().set(HttpHeaders.RETRY_AFTER, Long.toString(seconds));
        return ex;
    }

    /** 같은 이메일로 확인 중인 시도가 있어서 지금은 받지 않는다. 확인이 끝나면 곧 결과가 정해지므로 짧게 기다리게 한다. */
    private static ApiException attemptsInProgress() {
        var ex = new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_LOGIN_ATTEMPTS",
                "같은 계정의 비밀번호를 확인하고 있습니다. 잠시 뒤에 다시 시도해 주세요.");
        ex.getHeaders().set(HttpHeaders.RETRY_AFTER, "1");
        return ex;
    }

    /**
     * @param count 연달아 실패한 횟수 (확정된 것만)
     * @param inFlight 비밀번호를 확인하는 중인 시도 수
     */
    private record Attempts(int count, @Nullable Instant lockedUntil, int inFlight) {

        static final Attempts NONE = new Attempts(0, null, 0);

        /** 막힌 상태면 남은 시간, 아니면 null */
        @Nullable Duration remainingLockAt(Instant now) {
            return (lockedUntil != null && now.isBefore(lockedUntil)) ? Duration.between(now, lockedUntil) : null;
        }
    }
}

package com.planny.server.account;

import com.planny.server.shared.ApiException;
import java.time.Duration;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;

/**
 * Argon2는 해시 한 번에 메모리를 19 MiB 쓴다. 가상 스레드로 가입, 로그인 요청이 한꺼번에 몰려도
 * 메모리가 모자라지 않게, 동시에 계산하는 해시 수를 제한한다. 나머지 요청은 정해진 시간까지만
 * 차례를 기다리고, 넘으면 503으로 답해서 요청이 끝없이 쌓이지 않게 한다.
 */
final class BoundedPasswordEncoder implements PasswordEncoder {

    private final PasswordEncoder delegate;

    private final Semaphore permits;

    private final Duration waitTimeout;

    BoundedPasswordEncoder(PasswordEncoder delegate, int maxConcurrentHashes, Duration waitTimeout) {
        this.delegate = delegate;
        this.waitTimeout = waitTimeout;
        this.permits = new Semaphore(maxConcurrentHashes);
    }

    @Override
    public @Nullable String encode(@Nullable CharSequence rawPassword) {
        return limited(() -> delegate.encode(rawPassword));
    }

    @Override
    public boolean matches(@Nullable CharSequence rawPassword, @Nullable String encodedPassword) {
        return limited(() -> delegate.matches(rawPassword, encodedPassword));
    }

    @Override
    public boolean upgradeEncoding(@Nullable String encodedPassword) {
        return delegate.upgradeEncoding(encodedPassword);
    }

    private <T> T limited(Supplier<T> hashing) {
        acquire();
        try {
            return hashing.get();
        }
        finally {
            permits.release();
        }
    }

    private void acquire() {
        try {
            if (permits.tryAcquire(waitTimeout.toNanos(), TimeUnit.NANOSECONDS)) {
                return;
            }
        }
        catch (InterruptedException ex) {
            // 인터럽트 상태를 되돌려 놓고 이 요청은 포기한다
            Thread.currentThread().interrupt();
        }
        var busy = new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "SERVER_BUSY",
                "요청이 몰려 처리하지 못했습니다. 잠시 뒤에 다시 시도해 주세요.");
        busy.getHeaders().set(HttpHeaders.RETRY_AFTER, "1");
        throw busy;
    }
}

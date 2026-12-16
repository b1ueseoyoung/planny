package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.planny.server.shared.ApiException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;

class BoundedPasswordEncoderTests {

    @Test
    void hashesAtMostTheAllowedNumberAtOnce() {
        var running = new AtomicInteger();
        var maxRunning = new AtomicInteger();
        PasswordEncoder slowEncoder = new PasswordEncoder() {
            @Override
            public String encode(@Nullable CharSequence rawPassword) {
                maxRunning.accumulateAndGet(running.incrementAndGet(), Math::max);
                try {
                    Thread.sleep(20);
                }
                catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                }
                running.decrementAndGet();
                return "hash";
            }

            @Override
            public boolean matches(@Nullable CharSequence rawPassword, @Nullable String encodedPassword) {
                return true;
            }
        };
        var encoder = new BoundedPasswordEncoder(slowEncoder, 2, Duration.ofSeconds(5));

        List<Future<?>> hashes = new ArrayList<>();
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < 20; i++) {
                hashes.add(executor.submit(() -> encoder.encode("password")));
            }
        }

        assertThat(hashes).allSatisfy(hash -> assertThat(hash).succeedsWithin(Duration.ofSeconds(5)));
        assertThat(maxRunning.get()).isBetween(1, 2);
    }

    @Test
    void answersServerBusyWhenWaitingTooLong() throws Exception {
        var release = new CountDownLatch(1);
        var started = new CountDownLatch(1);
        var calls = new AtomicInteger();
        PasswordEncoder blocking = new PasswordEncoder() {
            @Override
            public String encode(@Nullable CharSequence rawPassword) {
                calls.incrementAndGet();
                started.countDown();
                try {
                    release.await();
                }
                catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                }
                return "hash";
            }

            @Override
            public boolean matches(@Nullable CharSequence rawPassword, @Nullable String encodedPassword) {
                return true;
            }
        };
        var encoder = new BoundedPasswordEncoder(blocking, 1, Duration.ofMillis(100));
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            executor.submit(() -> encoder.encode("first"));
            started.await();

            assertThatThrownBy(() -> encoder.matches("second", "hash"))
                    .isInstanceOfSatisfying(ApiException.class, ex -> {
                        assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
                        assertThat(ex.getBody().getProperties()).containsEntry("code", "SERVER_BUSY");
                        assertThat(ex.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("1");
                    });
            assertThat(calls.get()).isEqualTo(1);
            release.countDown();
        }
    }

    @Test
    void restoresInterruptFlagWhenInterruptedWhileWaiting() {
        var encoder = new BoundedPasswordEncoder(new PasswordEncoder() {
            @Override
            public String encode(@Nullable CharSequence rawPassword) {
                return "hash";
            }

            @Override
            public boolean matches(@Nullable CharSequence rawPassword, @Nullable String encodedPassword) {
                return true;
            }
        }, 1, Duration.ofSeconds(5));

        Thread.currentThread().interrupt();
        try {
            assertThatThrownBy(() -> encoder.encode("password")).isInstanceOf(ApiException.class);
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
        }
        finally {
            Thread.interrupted();
        }
    }
}

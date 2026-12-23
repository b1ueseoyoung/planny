package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.planny.server.MutableClock;
import com.planny.server.shared.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.QueryTimeoutException;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.password.CompromisedPasswordChecker;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.support.TransactionOperations;

/** 비밀번호가 틀린 게 아닌 이유로 로그인이 끝나면 시도 횟수를 쓰지 않는지 본다 */
class AuthServiceLoginTests {

    private final UserRepository users = mock(UserRepository.class);

    private final PasswordEncoder encoder = mock(PasswordEncoder.class);

    private final LoginAttemptLimiter limiter = new LoginAttemptLimiter(
            new AuthProperties(Duration.ofDays(30), Duration.ofSeconds(30), 5, Duration.ofMinutes(5),
                    Duration.ofMinutes(15), Duration.ofSeconds(5)),
            new MutableClock(Instant.parse("2026-12-01T00:00:00Z")));

    private AuthService service;

    private final LoginRequest request = new LoginRequest("me@example.com", "password1234");

    @BeforeEach
    void setUp() {
        // AuthService 생성자가 더미 해시를 만들므로 encode를 먼저 정해 둔다
        when(encoder.encode(anyString())).thenReturn("dummy-hash");
        service = new AuthService(users, encoder, mock(CompromisedPasswordChecker.class), mock(TokenService.class), limiter,
                mock(SecurityEventRecorder.class), TransactionOperations.withoutTransaction());
    }

    @Test
    void databaseErrorsDoNotLockTheUser() {
        when(users.findByEmail(anyString())).thenThrow(new QueryTimeoutException("db down"));
        for (int i = 0; i < 10; i++) {
            assertThatThrownBy(() -> service.login(request, "203.0.113.1")).isInstanceOf(QueryTimeoutException.class);
        }

        // 10번 서버 사정으로 실패했어도 시도로 세지 않아서 아직 막히지 않았다
        assertThatCode(() -> limiter.begin("me@example.com")).doesNotThrowAnyException();
    }

    @Test
    void busyEncoderDoesNotLockTheUser() {
        when(users.findByEmail(anyString())).thenReturn(Optional.empty());
        when(encoder.matches(anyString(), anyString())).thenThrow(
                new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "SERVER_BUSY", "busy"));
        for (int i = 0; i < 10; i++) {
            assertThatThrownBy(() -> service.login(request, "203.0.113.1")).isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
        }

        assertThatCode(() -> limiter.begin("me@example.com")).doesNotThrowAnyException();
    }
}

package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import com.jayway.jsonpath.JsonPath;
import com.planny.server.TestAccounts;
import com.planny.server.TestcontainersConfiguration;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 보안 기록이 알맞은 때에 한 번씩 남고, 이메일이나 주소가 로그로 새지 않는지 본다. 테스트마다 다른 주소를 써서 서로 섞이지 않는다. */
@ExtendWith(OutputCaptureExtension.class)
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class SecurityEventTests {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    SecurityEventRecorder recorder;

    @Autowired
    SecurityEventCleanup cleanup;

    @Test
    void recordsSignupAndLogin() {
        String email = newEmail();
        String address = "203.0.113.21";
        assertThat(post("signup", address, credentials(email, TestAccounts.PASSWORD))).hasStatus(HttpStatus.CREATED);
        assertThat(login(address, email, TestAccounts.PASSWORD)).hasStatusOk();

        UUID userId = userIdOf(email);
        assertThat(eventsFrom(address)).containsExactly(
                new Event("signed_up", userId), new Event("login_succeeded", userId));
    }

    @Test
    void recordsLoginFailuresAndTheMomentTheAccountLocks(CapturedOutput output) {
        var user = TestAccounts.signUp(mvc);
        UUID userId = userIdOf(user.email());
        String address = "203.0.113.22";

        for (int i = 0; i < 5; i++) {
            assertThat(login(address, user.email(), "wrong password")).hasStatus(HttpStatus.UNAUTHORIZED);
        }
        // 막힌 뒤의 시도는 비밀번호를 확인하지 않으므로 더 남기지 않는다
        assertThat(login(address, user.email(), "wrong password")).hasStatus(HttpStatus.TOO_MANY_REQUESTS);

        var failed = new Event("login_failed", userId);
        assertThat(eventsFrom(address)).containsExactly(
                failed, failed, failed, failed, failed, new Event("account_locked", userId));
        assertThat(output.getAll()).contains("account_locked").contains(userId.toString())
                .doesNotContain(user.email()).doesNotContain(address).doesNotContain("wrong password");
    }

    @Test
    void unknownEmailIsRecordedWithoutTheEmail(CapturedOutput output) {
        String email = newEmail();
        String address = "203.0.113.23";

        assertThat(login(address, email, "wrong password")).hasStatus(HttpStatus.UNAUTHORIZED);

        assertThat(eventsFrom(address)).containsExactly(new Event("login_failed", null));
        assertThat(output.getAll()).contains("login_failed").doesNotContain(email);
    }

    @Test
    void recordsReusedRefreshTokenOnce(CapturedOutput output) {
        var user = TestAccounts.signUp(mvc);
        String address = "203.0.113.24";
        String second = refreshTokenOf(refresh(address, user.refreshToken()));
        assertThat(refresh(address, second)).hasStatusOk();

        // 후속 토큰까지 쓰인 뒤 처음 토큰이 다시 오면 탈취로 본다. 이미 끊은 로그인의 토큰이 또 와도 다시 남기지 않는다
        assertThat(refresh(address, user.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(address, user.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);

        assertThat(eventsFrom(address)).containsExactly(
                new Event("refresh_token_reused", userIdOf(user.email())));
        assertThat(output.getAll()).doesNotContain(user.refreshToken()).doesNotContain(second);
    }

    @Test
    void tokenUsedAfterLogoutIsNotTheft() {
        var user = TestAccounts.signUp(mvc);
        String address = "203.0.113.25";
        String current = refreshTokenOf(refresh(address, user.refreshToken()));
        assertThat(post("logout", address, refreshBody(current))).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(refresh(address, user.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(address, current)).hasStatus(HttpStatus.UNAUTHORIZED);

        assertThat(eventsFrom(address)).isEmpty();
    }

    @Test
    void failureToSaveDoesNotBreakTheRequest(CapturedOutput output) {
        // 없는 사용자라 외래 키를 어겨 저장에 실패한다
        assertThatCode(() -> recorder.record(SecurityEventType.LOGIN_SUCCEEDED, UUID.randomUUID(), "203.0.113.26"))
                .doesNotThrowAnyException();

        assertThat(eventsFrom("203.0.113.26")).isEmpty();
        assertThat(output.getAll()).contains("보안 기록을 DB에 저장하지 못했습니다").doesNotContain("203.0.113.26");
    }

    @Test
    void withdrawalDeletesTheUsersEvents() {
        var user = TestAccounts.signUp(mvc);
        String address = "203.0.113.27";
        assertThat(login(address, user.email(), "wrong password")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(eventsFrom(address)).hasSize(1);

        assertThat(mvc.delete().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(eventsFrom(address)).isEmpty();
    }

    @Test
    void cleanupDeletesOnlyEventsPastRetention() {
        String address = "203.0.113.28";
        recorder.record(SecurityEventType.LOGIN_FAILED, null, address);
        recorder.record(SecurityEventType.ACCOUNT_LOCKED, null, address);
        jdbc.sql("""
                UPDATE security_events SET occurred_at = now() - interval '91 days'
                WHERE client_address = ? AND event_type = 'login_failed'""").param(address).update();

        cleanup.deleteExpired();

        assertThat(eventsFrom(address)).containsExactly(new Event("account_locked", null));
    }

    @Test
    void databaseAcceptsEveryEventType() {
        String address = "203.0.113.29";
        for (SecurityEventType type : SecurityEventType.values()) {
            recorder.record(type, null, address);
        }

        assertThat(eventsFrom(address)).hasSize(SecurityEventType.values().length);
    }

    private record Event(String type, @Nullable UUID userId) {
    }

    private List<Event> eventsFrom(String address) {
        return jdbc.sql("SELECT event_type, user_id FROM security_events WHERE client_address = ? ORDER BY occurred_at, id")
                .param(address)
                .query((rs, row) -> new Event(rs.getString("event_type"), rs.getObject("user_id", UUID.class)))
                .list();
    }

    private UUID userIdOf(String email) {
        return jdbc.sql("SELECT id FROM users WHERE email = ?").param(email).query(UUID.class).single();
    }

    private MvcTestResult login(String address, String email, String password) {
        return post("login", address, credentials(email, password));
    }

    private MvcTestResult refresh(String address, String refreshToken) {
        return post("refresh", address, refreshBody(refreshToken));
    }

    private MvcTestResult post(String path, String address, String body) {
        return mvc.post().uri("/api/v1/auth/" + path)
                .with(request -> {
                    request.setRemoteAddr(address);
                    return request;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private static String newEmail() {
        return "user-" + UUID.randomUUID() + "@example.com";
    }

    private static String credentials(String email, String password) {
        return """
                {"email": "%s", "password": "%s"}""".formatted(email, password);
    }

    private static String refreshBody(String refreshToken) {
        return """
                {"refreshToken": "%s"}""".formatted(refreshToken);
    }

    private static String refreshTokenOf(MvcTestResult result) {
        return JsonPath.read(new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8),
                "$.refreshToken");
    }
}

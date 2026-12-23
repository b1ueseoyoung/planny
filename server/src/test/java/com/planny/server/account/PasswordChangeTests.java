package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.jayway.jsonpath.JsonPath;
import com.planny.server.TestAccounts;
import com.planny.server.TestcontainersConfiguration;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.support.TransactionTemplate;

/** 비밀번호를 바꾸면 예전 비밀번호와 다른 기기의 로그인이 모두 막히는지 본다. 테스트마다 다른 주소를 쓴다. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class PasswordChangeTests {

    private static final String NEW_PASSWORD = "new horse battery";

    private static final AtomicInteger NEXT_ADDRESS = new AtomicInteger(1);

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    UserRepository users;

    @Autowired
    RefreshTokenService refreshTokens;

    @Autowired
    TransactionTemplate transactions;

    private final String address = "192.0.2." + NEXT_ADDRESS.getAndIncrement();

    @Test
    void onlyTheNewPasswordWorksAfterwards() {
        var user = TestAccounts.signUp(mvc);

        assertThat(change(user, TestAccounts.PASSWORD, NEW_PASSWORD)).hasStatusOk();

        assertThat(login(user.email(), TestAccounts.PASSWORD)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(login(user.email(), NEW_PASSWORD)).hasStatusOk();
    }

    @Test
    void endsLoginsOnOtherDevicesAndKeepsThisOne() {
        var user = TestAccounts.signUp(mvc);
        String otherDevice = read(login(user.email(), TestAccounts.PASSWORD), "$.refreshToken");

        MvcTestResult changed = change(user, TestAccounts.PASSWORD, NEW_PASSWORD);

        assertThat(refresh(otherDevice)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(user.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri("/api/v1/me")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + read(changed, "$.accessToken"))).hasStatusOk();
        assertThat(refresh(read(changed, "$.refreshToken"))).hasStatusOk();
        // 끊긴 기기가 예전 토큰을 보내는 것은 탈취가 아니다
        assertThat(events()).containsExactly("login_succeeded", "password_changed");
    }

    @Test
    void wrongCurrentPasswordIsCountedLikeAFailedLogin() {
        var user = TestAccounts.signUp(mvc);

        for (int i = 0; i < 5; i++) {
            assertThat(change(user, "wrong password", NEW_PASSWORD)).hasStatus(HttpStatus.BAD_REQUEST)
                    .bodyJson().extractingPath("$.errors[*].field").asArray().containsExactly("currentPassword");
        }

        assertThat(change(user, TestAccounts.PASSWORD, NEW_PASSWORD)).hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .hasHeader(HttpHeaders.RETRY_AFTER, "300");
        assertThat(login(user.email(), TestAccounts.PASSWORD)).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(refresh(user.refreshToken())).hasStatusOk();
        String failed = "password_change_failed";
        assertThat(events()).containsExactly(failed, failed, failed, failed, failed, "account_locked");
    }

    @Test
    void rejectsShortSameOrLeakedNewPassword() {
        var user = TestAccounts.signUp(mvc);

        for (String rejected : List.of("short", TestAccounts.PASSWORD, TestAccounts.LEAKED_PASSWORD)) {
            assertThat(change(user, TestAccounts.PASSWORD, rejected)).hasStatus(HttpStatus.BAD_REQUEST)
                    .bodyJson().extractingPath("$.errors[*].field").asArray().containsExactly("newPassword");
        }

        assertThat(login(user.email(), TestAccounts.PASSWORD)).hasStatusOk();
        assertThat(refresh(user.refreshToken())).hasStatusOk();
    }

    @Test
    void needsLogin() {
        assertThat(mvc.put().uri("/api/v1/me/password").contentType(MediaType.APPLICATION_JSON)
                .content(body(TestAccounts.PASSWORD, NEW_PASSWORD))).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void tokenBeingRotatedOnAnotherDeviceIsAlsoRevoked() {
        var user = TestAccounts.signUp(mvc);
        UUID userId = userIdOf(user);

        // 다른 기기가 새 토큰을 만들었지만 아직 커밋하지 않은 사이에 비밀번호를 바꾼다
        CompletableFuture<?> ending = transactions.execute(status -> {
            assertThat(refreshTokens.rotate(user.refreshToken())).isInstanceOf(RotationResult.Rotated.class);
            var waiting = CompletableFuture.runAsync(() -> refreshTokens.endAllAndStartFamily(userId));
            await().until(() -> jdbc.sql("SELECT count(*) FROM pg_locks WHERE NOT granted").query(Long.class).single() > 0);
            return waiting;
        });
        ending.join();

        assertThat(jdbc.sql("SELECT count(*) FROM refresh_tokens WHERE user_id = ? AND revoked_at IS NULL")
                .param(userId).query(Long.class).single()).isEqualTo(1L);
    }

    @Test
    void savingTheNameDoesNotBringBackTheOldPassword() {
        var user = TestAccounts.signUp(mvc);
        UUID userId = userIdOf(user);

        // 이름을 바꾸는 요청이 사용자를 읽은 뒤 저장하기 전에 비밀번호가 바뀐다
        transactions.executeWithoutResult(status -> {
            User loaded = users.findById(userId).orElseThrow();
            CompletableFuture.runAsync(() -> assertThat(change(user, TestAccounts.PASSWORD, NEW_PASSWORD)).hasStatusOk())
                    .join();
            loaded.changeUserName("서영");
        });

        assertThat(login(user.email(), NEW_PASSWORD)).hasStatusOk();
    }

    private MvcTestResult change(TestAccounts.SignedUp user, String currentPassword, String newPassword) {
        return mvc.put().uri("/api/v1/me/password")
                .with(request -> {
                    request.setRemoteAddr(address);
                    return request;
                })
                .header(HttpHeaders.AUTHORIZATION, user.bearer())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body(currentPassword, newPassword))
                .exchange();
    }

    private MvcTestResult login(String email, String password) {
        return post("login", """
                {"email": "%s", "password": "%s"}""".formatted(email, password));
    }

    private MvcTestResult refresh(String refreshToken) {
        return post("refresh", """
                {"refreshToken": "%s"}""".formatted(refreshToken));
    }

    private MvcTestResult post(String path, String body) {
        return mvc.post().uri("/api/v1/auth/" + path)
                .with(request -> {
                    request.setRemoteAddr(address);
                    return request;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content(body)
                .exchange();
    }

    private List<String> events() {
        return jdbc.sql("SELECT event_type FROM security_events WHERE client_address = ? ORDER BY occurred_at, id")
                .param(address).query(String.class).list();
    }

    private UUID userIdOf(TestAccounts.SignedUp user) {
        return jdbc.sql("SELECT id FROM users WHERE email = ?").param(user.email()).query(UUID.class).single();
    }

    private static String body(String currentPassword, String newPassword) {
        return """
                {"currentPassword": "%s", "newPassword": "%s"}""".formatted(currentPassword, newPassword);
    }

    private static String read(MvcTestResult result, String path) {
        return JsonPath.read(new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8), path);
    }
}

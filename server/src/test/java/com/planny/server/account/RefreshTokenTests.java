package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.planny.server.TestAccounts;
import com.planny.server.TestcontainersConfiguration;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class RefreshTokenTests {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    RefreshTokenCleanup cleanup;

    @Test
    void loginGivesRefreshTokenValidFor30Days() {
        var user = TestAccounts.signUp(mvc);

        assertThat(user.refreshToken()).matches("[A-Za-z0-9_-]{43}");
        assertThat(login(user.email())).bodyJson()
                .extractingPath("$.refreshTokenExpiresIn").isEqualTo(30 * 24 * 60 * 60);
    }

    @Test
    void refreshGivesNewTokensAndOldOneStopsWorking() {
        var user = TestAccounts.signUp(mvc);

        var refreshed = refresh(user.refreshToken());
        assertThat(refreshed).hasStatusOk();
        String newRefreshToken = refreshTokenOf(refreshed);
        assertThat(newRefreshToken).isNotEqualTo(user.refreshToken());

        assertThat(refresh(newRefreshToken)).hasStatusOk();
    }

    @Test
    void missedRefreshResponseCanBeRetriedWithinGraceWindow() {
        var user = TestAccounts.signUp(mvc);
        // 첫 갱신 응답이 통신 끊김으로 클라이언트에 닿지 않았다고 가정한다
        String lostToken = refreshTokenOf(refresh(user.refreshToken()));

        // 유예 시간(30초) 안에 같은 토큰으로 다시 시도하면 새 토큰을 받아 로그인이 유지된다
        var retried = refresh(user.refreshToken());
        assertThat(retried).hasStatusOk();
        String replacement = refreshTokenOf(retried);
        assertThat(replacement).isNotEqualTo(user.refreshToken()).isNotEqualTo(lostToken);

        // 응답을 놓쳐 쓰이지 못한 직전 후속 토큰은 폐기돼 있다
        long revokedLost = jdbc.sql("SELECT count(*) FROM refresh_tokens WHERE token_hash = ? AND revoked_at IS NOT NULL")
                .param(RefreshTokenService.hash(lostToken)).query(Long.class).single();
        assertThat(revokedLost).isEqualTo(1L);

        // 재시도로 받은 새 토큰으로 다음 갱신도 정상 동작한다
        assertThat(refresh(replacement)).hasStatusOk();
    }

    @Test
    void reusedRefreshTokenAfterGraceWindowRevokesTheWholeLogin() {
        var user = TestAccounts.signUp(mvc);
        String next = refreshTokenOf(refresh(user.refreshToken()));
        jdbc.sql("UPDATE refresh_tokens SET used_at = now() - interval '31 seconds' WHERE token_hash = ?")
                .param(RefreshTokenService.hash(user.refreshToken())).update();

        // 유예 시간이 지난 뒤 훔친 사람이 예전 토큰을 다시 쓰면
        assertThat(refresh(user.refreshToken()))
                .hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson().extractingPath("$.code").isEqualTo("INVALID_REFRESH_TOKEN");
        // 정상 사용자가 받은 다음 토큰까지 모두 막힌다
        assertThat(refresh(next)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void retryAfterSuccessorWasAlreadyUsedRevokesTheWholeLogin() {
        var user = TestAccounts.signUp(mvc);
        String second = refreshTokenOf(refresh(user.refreshToken()));
        // 정상 사용자가 이미 후속 토큰을 써서 세 번째 토큰으로 넘어갔다
        String third = refreshTokenOf(refresh(second));

        // 유예 시간 안이더라도 예전 토큰이 다시 오면 탈취로 보고 전체 로그인을 끊는다
        assertThat(refresh(user.refreshToken()))
                .hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson().extractingPath("$.code").isEqualTo("INVALID_REFRESH_TOKEN");
        assertThat(refresh(third)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void presentingSupersededRefreshTokenRevokesTheWholeLogin() {
        var user = TestAccounts.signUp(mvc);
        String firstSuccessor = refreshTokenOf(refresh(user.refreshToken()));
        // 다른 주체가 유예 시간 안에 예전 토큰을 재시도해 새 토큰을 가져간 경우
        String replacement = refreshTokenOf(refresh(user.refreshToken()));

        // 원래 후속 토큰을 들고 있던 쪽이 갱신을 시도하면 두 주체가 세션을 나눠 가진 것이므로 전체를 폐기한다
        assertThat(refresh(firstSuccessor))
                .hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson().extractingPath("$.code").isEqualTo("INVALID_REFRESH_TOKEN");
        assertThat(refresh(replacement)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void repeatedRetriesDoNotExtendGraceWindow() {
        var user = TestAccounts.signUp(mvc);
        refresh(user.refreshToken());
        var firstUsedAt = jdbc.sql("SELECT used_at FROM refresh_tokens WHERE token_hash = ?")
                .param(RefreshTokenService.hash(user.refreshToken())).query(OffsetDateTime.class).single().toInstant();

        String retriedToken = refreshTokenOf(refresh(user.refreshToken()));
        var usedAtAfterRetry = jdbc.sql("SELECT used_at FROM refresh_tokens WHERE token_hash = ?")
                .param(RefreshTokenService.hash(user.refreshToken())).query(OffsetDateTime.class).single().toInstant();
        assertThat(usedAtAfterRetry).isEqualTo(firstUsedAt);

        // 첫 사용 시각 기준 유예 시간이 지나면 재시도 이력이 있어도 거절하고 전체를 폐기한다
        jdbc.sql("UPDATE refresh_tokens SET used_at = now() - interval '31 seconds' WHERE token_hash = ?")
                .param(RefreshTokenService.hash(user.refreshToken())).update();
        assertThat(refresh(user.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(retriedToken)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void logoutRevokesOnlyThatDevice() {
        var user = TestAccounts.signUp(mvc);
        String otherDevice = refreshTokenOf(login(user.email()));

        assertThat(post("/api/v1/auth/logout", user.refreshToken())).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(refresh(user.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(refresh(otherDevice)).hasStatusOk();
    }

    @Test
    void logoutWithUnknownTokenStillSucceeds() {
        assertThat(post("/api/v1/auth/logout", "unknown-token")).hasStatus(HttpStatus.NO_CONTENT);
    }

    @Test
    void expiredRefreshTokenIsRejected() {
        var user = TestAccounts.signUp(mvc);
        jdbc.sql("UPDATE refresh_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = ?")
                .param(RefreshTokenService.hash(user.refreshToken())).update();

        assertThat(refresh(user.refreshToken())).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void cleanupDeletesOnlyExpiredTokens() {
        var away = TestAccounts.signUp(mvc);
        var active = TestAccounts.signUp(mvc);
        String next = refreshTokenOf(refresh(away.refreshToken()));
        // 다시 로그인하지 않은 사용자의 토큰 두 개가 이어진 채로 만료됐다
        jdbc.sql("UPDATE refresh_tokens SET expires_at = now() - interval '1 second' WHERE token_hash IN (?, ?)")
                .param(RefreshTokenService.hash(away.refreshToken())).param(RefreshTokenService.hash(next)).update();

        cleanup.deleteExpired();

        assertThat(tokenCount(away.email())).isZero();
        assertThat(tokenCount(active.email())).isEqualTo(1L);
        assertThat(refresh(active.refreshToken())).hasStatusOk();
    }

    @Test
    void onlyHashOfRefreshTokenIsStored() {
        var user = TestAccounts.signUp(mvc);

        long matchingRows = jdbc.sql("SELECT count(*) FROM refresh_tokens WHERE token_hash = sha256(convert_to(?, 'UTF8'))")
                .param(user.refreshToken()).query(Long.class).single();
        assertThat(matchingRows).isEqualTo(1L);
    }

    private long tokenCount(String email) {
        return jdbc.sql("SELECT count(*) FROM refresh_tokens t JOIN users u ON u.id = t.user_id WHERE u.email = ?")
                .param(email).query(Long.class).single();
    }

    private MvcTestResult login(String email) {
        return mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"email": "%s", "password": "%s"}""".formatted(email, TestAccounts.PASSWORD))
                .exchange();
    }

    private MvcTestResult refresh(String refreshToken) {
        return post("/api/v1/auth/refresh", refreshToken);
    }

    private MvcTestResult post(String uri, String refreshToken) {
        return mvc.post().uri(uri).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"refreshToken": "%s"}""".formatted(refreshToken))
                .exchange();
    }

    private static String refreshTokenOf(MvcTestResult result) {
        return JsonPath.read(new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8),
                "$.refreshToken");
    }
}

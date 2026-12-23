package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;

import com.planny.server.TestAccounts;
import com.planny.server.TestAccounts.SignedUp;
import com.planny.server.TestcontainersConfiguration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
    "planny.ai.credits.monthly-limit=3",
    "planny.ai.credits.daily-predict-limit=2",
    "planny.auth.rate-limit.bff-secret=test-ai-bff-secret",
})
class AiUsageTests {

    private static final String BFF_SECRET = "test-ai-bff-secret";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Test
    void tracksMonthlyCreditsAndDailyPredictLimitSeparately() {
        SignedUp user = TestAccounts.signUp(mvc);

        // 초기 조회는 BFF 비밀키 없이 사용자 JWT만으로 가능하다
        assertThat(mvc.get().uri("/api/v1/me/ai-usage").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {
                          "monthlyLimit": 3,
                          "monthlyUsed": 0,
                          "monthlyRemaining": 3,
                          "dailyPredictLimit": 2,
                          "dailyPredictUsed": 0,
                          "dailyPredictRemaining": 2
                        }""");

        // chat, insights, receipt 3건으로 월간 크레딧 소진
        var first = consume(user, "chat");
        assertThat(first)
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"allowed": true, "summary": {"monthlyUsed": 1, "monthlyRemaining": 2, "dailyPredictUsed": 0}}""");
        String firstUsageId = new String(
                        first.getResponse().getContentAsByteArray(), java.nio.charset.StandardCharsets.UTF_8)
                .replaceAll(".*\"usageId\":\"([^\"]+)\".*", "$1");
        assertThat(UUID.fromString(firstUsageId)).isNotNull();

        assertThat(consume(user, "insights"))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"allowed": true, "summary": {"monthlyUsed": 2, "monthlyRemaining": 1}}""");

        assertThat(consume(user, "receipt"))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"allowed": true, "summary": {"monthlyUsed": 3, "monthlyRemaining": 0}}""");

        // 월간 크레딧 0일 때 chat 요청은 allowed: false
        assertThat(consume(user, "chat"))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"allowed": false, "usageId": null, "summary": {"monthlyUsed": 3, "monthlyRemaining": 0}}""");

        // 일정 예상(predict)은 월간 크레딧과 별도로 일일 한도(2회)를 쓴다
        assertThat(consume(user, "predict"))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"allowed": true, "summary": {"monthlyUsed": 3, "monthlyRemaining": 0, "dailyPredictUsed": 1, "dailyPredictRemaining": 1}}""");
        assertThat(consume(user, "predict"))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"allowed": true, "summary": {"dailyPredictUsed": 2, "dailyPredictRemaining": 0}}""");
        assertThat(consume(user, "predict"))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"allowed": false, "usageId": null, "summary": {"dailyPredictUsed": 2, "dailyPredictRemaining": 0}}""");

        // 실패 환불은 정확히 1회만 복구된다
        assertThat(refund(user, firstUsageId))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"monthlyUsed": 2, "monthlyRemaining": 1}""");
        // 같은 usageId로 중복 환불해도 늘어나지 않는다
        assertThat(refund(user, firstUsageId))
                .hasStatusOk()
                .bodyJson()
                .isLenientlyEqualTo("""
                        {"monthlyUsed": 2, "monthlyRemaining": 1}""");
    }

    @Test
    void rejectsConsumeAndRefundWithoutMatchingBffSecret() {
        SignedUp user = TestAccounts.signUp(mvc);

        assertThat(mvc.post().uri("/api/v1/me/ai-usage/consume")
                .header(HttpHeaders.AUTHORIZATION, user.bearer())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"feature": "chat"}"""))
                .hasStatus(HttpStatus.FORBIDDEN);

        assertThat(mvc.post().uri("/api/v1/me/ai-usage/refund")
                .header(HttpHeaders.AUTHORIZATION, user.bearer())
                .header(ClientAddressResolver.HEADER_BFF_SECRET, "wrong-secret")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"usageId": "%s"}""".formatted(UUID.randomUUID())))
                .hasStatus(HttpStatus.FORBIDDEN);
    }

    @Test
    void deletingAccountCascadesAiUsageEvents() {
        SignedUp user = TestAccounts.signUp(mvc);
        assertThat(consume(user, "chat")).hasStatusOk();

        UUID userId = jdbc.sql("SELECT id FROM users WHERE email = ?")
                .param(user.email().toLowerCase(java.util.Locale.ROOT))
                .query(UUID.class)
                .single();
        assertThat(jdbc.sql("SELECT count(*) FROM ai_usage_events WHERE user_id = ?")
                .param(userId).query(Long.class).single()).isEqualTo(1L);

        assertThat(mvc.delete().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(jdbc.sql("SELECT count(*) FROM ai_usage_events WHERE user_id = ?")
                .param(userId).query(Long.class).single()).isZero();
    }

    private org.springframework.test.web.servlet.assertj.MvcTestResult consume(SignedUp user, String feature) {
        return mvc.post().uri("/api/v1/me/ai-usage/consume")
                .header(HttpHeaders.AUTHORIZATION, user.bearer())
                .header(ClientAddressResolver.HEADER_BFF_SECRET, BFF_SECRET)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"feature": "%s"}""".formatted(feature))
                .exchange();
    }

    private org.springframework.test.web.servlet.assertj.MvcTestResult refund(SignedUp user, String usageId) {
        return mvc.post().uri("/api/v1/me/ai-usage/refund")
                .header(HttpHeaders.AUTHORIZATION, user.bearer())
                .header(ClientAddressResolver.HEADER_BFF_SECRET, BFF_SECRET)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"usageId": "%s"}""".formatted(usageId))
                .exchange();
    }
}

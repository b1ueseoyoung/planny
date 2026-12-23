package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;

import com.planny.server.TestAccounts;
import com.planny.server.TestAccounts.SignedUp;
import com.planny.server.TestcontainersConfiguration;
import java.util.Locale;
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
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
@AutoConfigureMockMvc
class MeTests {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Test
    void showsMyProfile() {
        var user = TestAccounts.signUp(mvc);

        assertThat(mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatusOk()
                .bodyJson()
                .isStrictlyEqualTo("""
                        {"email": "%s", "userName": "나", "budget": 1200000}""".formatted(user.email()));
    }

    @Test
    void changesOnlyTheFieldsSent() {
        var user = TestAccounts.signUp(mvc);

        assertThat(patch(user, """
                {"userName": "  서영  ", "budget": 1500000}"""))
                .hasStatusOk()
                .bodyJson().isLenientlyEqualTo("""
                        {"userName": "서영", "budget": 1500000}""");
        assertThat(patch(user, """
                {"budget": 900000}"""))
                .bodyJson().isLenientlyEqualTo("""
                        {"userName": "서영", "budget": 900000}""");
        assertThat(patch(user, """
                {"userName": "   "}"""))
                .bodyJson().isLenientlyEqualTo("""
                        {"userName": "나", "budget": 900000}""");
    }

    @Test
    void rejectsInvalidChanges() {
        var user = TestAccounts.signUp(mvc);

        assertThat(patch(user, """
                {"userName": "%s", "budget": -1}""".formatted("가".repeat(21))))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().extractingPath("$.errors[*].field").asArray()
                .containsExactlyInAnyOrder("userName", "budget");
    }

    @Test
    void deleteRemovesAccountAndAllData() {
        var user = TestAccounts.signUp(mvc);
        UUID userId = userIdOf(user);
        UUID eventId = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO events (id, user_id, title, start_date, end_date, event_type)
                VALUES (?, ?, '여행', DATE '2026-12-01', DATE '2026-12-03', 'travel')""")
                .params(eventId, userId).update();
        jdbc.sql("""
                INSERT INTO transactions (id, user_id, spent_on, amount, category, merchant, event_id)
                VALUES (?, ?, DATE '2026-12-01', 120000, 'lodging', '강릉 숙소', ?)""")
                .params(UUID.randomUUID(), userId, eventId).update();

        assertThat(mvc.delete().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatus(HttpStatus.NO_CONTENT);

        for (String table : new String[] {"users", "refresh_tokens", "security_events", "events", "transactions"}) {
            String column = table.equals("users") ? "id" : "user_id";
            assertThat(jdbc.sql("SELECT count(*) FROM " + table + " WHERE " + column + " = ?").param(userId)
                    .query(Long.class).single()).as(table).isZero();
        }
        assertThat(mvc.get().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.post().uri("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"email": "%s", "password": "%s"}""".formatted(user.email(), TestAccounts.PASSWORD)))
                .hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void syncsUserPreferencesRoundTrip() {
        var user = TestAccounts.signUp(mvc);

        assertThat(mvc.get().uri("/api/v1/me/preferences").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatusOk()
                .bodyJson()
                .isStrictlyEqualTo("""
                        {"fixedExpenses":[],"monthlyBudgets":{},"savedGoals":{},"excludedCategories":[],"dailyBaseline":{}}""");

        String body = """
                {
                  "fixedExpenses": [
                    {"id":"fix_1","title":"월세","amount":550000,"category":"subscription","billingDay":25,"active":true}
                  ],
                  "monthlyBudgets": {"2026-12": 1500000},
                  "savedGoals": {"2026-12": {"delivery": 0.3, "cafe": 0.2}},
                  "excludedCategories": ["transport", "grocery"],
                  "dailyBaseline": {"meal": 13000, "transport": 4000}
                }""";

        assertThat(mvc.put().uri("/api/v1/me/preferences").header(HttpHeaders.AUTHORIZATION, user.bearer())
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .hasStatusOk()
                .bodyJson()
                .isStrictlyEqualTo(body);

        assertThat(mvc.get().uri("/api/v1/me/preferences").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatusOk()
                .bodyJson()
                .isStrictlyEqualTo(body);
    }

    @Test
    void rejectsInvalidPreferences() {
        var user = TestAccounts.signUp(mvc);

        String invalid = """
                {
                  "fixedExpenses": [
                    {"id":"fix_1","title":"월세","amount":0,"category":"subscription","billingDay":40,"active":true}
                  ],
                  "monthlyBudgets": {},
                  "savedGoals": {},
                  "excludedCategories": []
                }""";

        assertThat(mvc.put().uri("/api/v1/me/preferences").header(HttpHeaders.AUTHORIZATION, user.bearer())
                .contentType(MediaType.APPLICATION_JSON).content(invalid))
                .hasStatus(HttpStatus.BAD_REQUEST);
    }

    @Test
    void needsLogin() {
        assertThat(mvc.get().uri("/api/v1/me")).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri("/api/v1/me/preferences")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    private MvcTestResult patch(SignedUp user, String json) {
        return mvc.patch().uri("/api/v1/me").header(HttpHeaders.AUTHORIZATION, user.bearer())
                .contentType(MediaType.APPLICATION_JSON).content(json).exchange();
    }

    private UUID userIdOf(SignedUp user) {
        return jdbc.sql("SELECT id FROM users WHERE email = ?").param(user.email().toLowerCase(Locale.ROOT))
                .query(UUID.class).single();
    }

    @Test
    void rejectsUnknownCategoryInSavedGoals() {
        var user = TestAccounts.signUp(mvc);
        String body = """
                {"fixedExpenses": [], "monthlyBudgets": {},
                 "savedGoals": {"2026-12": {"not-a-category": 0.3}}, "excludedCategories": []}""";

        assertThat(mvc.put().uri("/api/v1/me/preferences").header(HttpHeaders.AUTHORIZATION, user.bearer())
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().extractingPath("$.code").isEqualTo("VALIDATION_FAILED");
    }

    @Test
    void readsPreferencesStoredWithUnknownCategoryKey() {
        var user = TestAccounts.signUp(mvc);
        // 검사를 넣기 전에 저장된 값처럼 알 수 없는 키가 섞인 채로 DB에 직접 넣는다
        jdbc.sql("UPDATE users SET preferences = ?::jsonb WHERE email = ?")
                .param("""
                        {"fixedExpenses": [], "monthlyBudgets": {},
                         "savedGoals": {"2026-12": {"meal": 0.3, "legacy-key": 0.5}}, "excludedCategories": []}""")
                .param(user.email())
                .update();

        assertThat(mvc.get().uri("/api/v1/me/preferences").header(HttpHeaders.AUTHORIZATION, user.bearer()))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.savedGoals")
                .isEqualTo(java.util.Map.of("2026-12", java.util.Map.of("meal", 0.3)));
    }
}

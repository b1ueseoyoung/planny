package com.planny.server.account;

import com.planny.server.shared.ApiException;
import com.planny.server.shared.UuidV7;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 계정별 월간 AI 크레딧과 일일 일정 예상 한도를 PostgreSQL 원장으로 관리한다.
 *
 * <p>동시 요청이 같은 계정의 잔여 크레딧을 중복 차감하지 않도록 차감 시점에 {@code users} 행을
 * {@code FOR UPDATE}로 잠근 뒤 집계·기록한다.
 */
@Service
class AiUsageService {

    private final JdbcClient jdbc;
    private final Clock clock;
    private final AiCreditProperties properties;

    AiUsageService(JdbcClient jdbc, Clock clock, AiCreditProperties properties) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.properties = properties;
    }

    @Transactional(readOnly = true)
    AiUsageSummary getSummary(UUID userId) {
        ensureUserExists(userId);
        return querySummary(userId, todayInPolicyZone());
    }

    @Transactional
    AiUsageConsumeResponse consume(UUID userId, AiUsageFeature feature) {
        lockUser(userId);
        Instant now = clock.instant();
        LocalDate today = now.atZone(properties.zoneId()).toLocalDate();
        YearMonth month = YearMonth.from(today);
        String billingMonth = month.toString();

        int monthlyUsed = queryMonthlyUsed(userId, billingMonth);
        int dailyPredictUsed = queryDailyPredictUsed(userId, today);

        if (feature.usesDailyPredictLimit()) {
            if (dailyPredictUsed >= properties.dailyPredictLimit()) {
                return new AiUsageConsumeResponse(
                        false, null, toSummary(monthlyUsed, dailyPredictUsed, month));
            }
        }
        else if (monthlyUsed + feature.creditCost() > properties.monthlyLimit()) {
            return new AiUsageConsumeResponse(
                    false, null, toSummary(monthlyUsed, dailyPredictUsed, month));
        }

        UUID usageId = UuidV7.generate();
        jdbc.sql("""
                INSERT INTO ai_usage_events (id, user_id, feature, cost, billing_month, usage_date, created_at)
                VALUES (:id, :userId, :feature, :cost, :billingMonth, :usageDate, :createdAt)""")
                .param("id", usageId)
                .param("userId", userId)
                .param("feature", feature.code())
                .param("cost", feature.creditCost())
                .param("billingMonth", billingMonth)
                .param("usageDate", today)
                .param("createdAt", now.atOffset(ZoneOffset.UTC))
                .update();

        int nextMonthlyUsed = monthlyUsed + feature.creditCost();
        int nextDailyPredictUsed = dailyPredictUsed + (feature.usesDailyPredictLimit() ? 1 : 0);
        return new AiUsageConsumeResponse(
                true, usageId, toSummary(nextMonthlyUsed, nextDailyPredictUsed, month));
    }

    /** AI 호출이 실패해 규칙으로 대체된 경우 해당 차감 건을 1회만 환불한다. */
    @Transactional
    AiUsageSummary refund(UUID userId, UUID usageId) {
        lockUser(userId);
        Instant now = clock.instant();
        jdbc.sql("""
                UPDATE ai_usage_events
                SET refunded_at = :refundedAt
                WHERE id = :id AND user_id = :userId AND refunded_at IS NULL""")
                .param("refundedAt", now.atOffset(ZoneOffset.UTC))
                .param("id", usageId)
                .param("userId", userId)
                .update();
        return querySummary(userId, now.atZone(properties.zoneId()).toLocalDate());
    }

    private LocalDate todayInPolicyZone() {
        return clock.instant().atZone(properties.zoneId()).toLocalDate();
    }

    private void ensureUserExists(UUID userId) {
        boolean exists = jdbc.sql("SELECT 1 FROM users WHERE id = :userId")
                .param("userId", userId)
                .query(Integer.class)
                .optional()
                .isPresent();
        if (!exists) {
            throw ApiException.notFound("사용자를 찾을 수 없습니다.");
        }
    }

    private void lockUser(UUID userId) {
        boolean exists = jdbc.sql("SELECT 1 FROM users WHERE id = :userId FOR UPDATE")
                .param("userId", userId)
                .query(Integer.class)
                .optional()
                .isPresent();
        if (!exists) {
            throw ApiException.notFound("사용자를 찾을 수 없습니다.");
        }
    }

    private AiUsageSummary querySummary(UUID userId, LocalDate today) {
        YearMonth month = YearMonth.from(today);
        int monthlyUsed = queryMonthlyUsed(userId, month.toString());
        int dailyPredictUsed = queryDailyPredictUsed(userId, today);
        return toSummary(monthlyUsed, dailyPredictUsed, month);
    }

    private int queryMonthlyUsed(UUID userId, String billingMonth) {
        Integer used = jdbc.sql("""
                SELECT COALESCE(SUM(cost), 0)
                FROM ai_usage_events
                WHERE user_id = :userId AND billing_month = :billingMonth AND refunded_at IS NULL""")
                .param("userId", userId)
                .param("billingMonth", billingMonth)
                .query(Integer.class)
                .single();
        return used != null ? used : 0;
    }

    private int queryDailyPredictUsed(UUID userId, LocalDate usageDate) {
        Integer used = jdbc.sql("""
                SELECT COUNT(*)
                FROM ai_usage_events
                WHERE user_id = :userId
                  AND usage_date = :usageDate
                  AND feature = :feature
                  AND refunded_at IS NULL""")
                .param("userId", userId)
                .param("usageDate", usageDate)
                .param("feature", AiUsageFeature.PREDICT.code())
                .query(Integer.class)
                .single();
        return used != null ? used : 0;
    }

    private AiUsageSummary toSummary(int monthlyUsed, int dailyPredictUsed, YearMonth month) {
        int monthlyRemaining = Math.max(0, properties.monthlyLimit() - monthlyUsed);
        int dailyPredictRemaining = Math.max(0, properties.dailyPredictLimit() - dailyPredictUsed);
        LocalDate resetDate = month.plusMonths(1).atDay(1);
        return new AiUsageSummary(
                properties.monthlyLimit(),
                monthlyUsed,
                monthlyRemaining,
                resetDate,
                properties.dailyPredictLimit(),
                dailyPredictUsed,
                dailyPredictRemaining);
    }
}

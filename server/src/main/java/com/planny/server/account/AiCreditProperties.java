package com.planny.server.account;

import java.time.ZoneId;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * 계정별 AI 크레딧과 일정 예상 일일 한도 설정.
 *
 * @param monthlyLimit 월간 AI 크레딧 한도 (질문·소비 분석·영수증·문자 보조 추출 합산)
 * @param dailyPredictLimit 계정별 하루 일정 예상 AI 호출 한도 (월간 크레딧과 별도로 집계)
 * @param timezone 월·일 초기화 기준 시간대 (기본값: Asia/Seoul)
 */
@ConfigurationProperties("planny.ai.credits")
record AiCreditProperties(
        @DefaultValue("30") int monthlyLimit,
        @DefaultValue("20") int dailyPredictLimit,
        @DefaultValue("Asia/Seoul") String timezone) {

    AiCreditProperties {
        if (monthlyLimit < 1 || dailyPredictLimit < 1) {
            throw new IllegalArgumentException("AI 크레딧과 일일 한도는 1 이상이어야 합니다.");
        }
        ZoneId.of(timezone);
    }

    ZoneId zoneId() {
        return ZoneId.of(timezone);
    }
}

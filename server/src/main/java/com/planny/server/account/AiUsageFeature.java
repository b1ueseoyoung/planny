package com.planny.server.account;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

/** AI 크레딧 또는 일일 한도를 쓰는 기능 종류. */
enum AiUsageFeature {
    CHAT("chat", 1),
    INSIGHTS("insights", 1),
    RECEIPT("receipt", 1),
    PARSE_EXPENSE("parse_expense", 1),
    PREDICT("predict", 0);

    private final String code;
    private final int creditCost;

    AiUsageFeature(String code, int creditCost) {
        this.code = code;
        this.creditCost = creditCost;
    }

    @JsonValue
    String code() {
        return code;
    }

    /** 월간 AI 크레딧에서 차감하는 양 (일정 예상은 0, 대신 일일 한도를 적용). */
    int creditCost() {
        return creditCost;
    }

    boolean usesDailyPredictLimit() {
        return this == PREDICT;
    }

    @JsonCreator
    static AiUsageFeature fromCode(String raw) {
        for (AiUsageFeature feature : values()) {
            if (feature.code.equals(raw)) {
                return feature;
            }
        }
        throw new IllegalArgumentException("지원하지 않는 AI 기능입니다: " + raw);
    }
}

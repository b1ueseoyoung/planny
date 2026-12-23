package com.planny.server.account;

import java.time.LocalDate;

/** 계정의 이번 달 AI 크레딧 잔여량과 오늘 일정 예상 잔여 횟수. */
record AiUsageSummary(
        int monthlyLimit,
        int monthlyUsed,
        int monthlyRemaining,
        LocalDate resetDate,
        int dailyPredictLimit,
        int dailyPredictUsed,
        int dailyPredictRemaining) {}

package com.planny.server.account;

import com.planny.server.shared.Category;
import com.planny.server.shared.Won;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

/** 매달 같은 날 나가는 고정 지출 (프론트 types.ts의 FixedExpense와 같은 모양) */
public record FixedExpenseDto(
        @NotBlank @Size(max = 100) String id,
        @NotBlank @Size(max = 100) String title,
        @Positive @Max(Won.MAX) long amount,
        @NotNull Category category,
        @Min(1) @Max(31) int billingDay,
        boolean active) {
}

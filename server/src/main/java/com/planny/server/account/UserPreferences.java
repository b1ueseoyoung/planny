package com.planny.server.account;

import com.planny.server.shared.Category;
import com.planny.server.shared.CategoryCode;
import com.planny.server.shared.Won;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/**
 * 사용자의 보조 설정 (고정 지출·달별 맞춤 예산·월별 절약 목표·절약 제외 카테고리·하루 생활비 시작값).
 * DB users.preferences 컬럼에 jsonb로 저장한다.
 */
public record UserPreferences(
        @NotNull @Size(max = 100) List<@NotNull @Valid FixedExpenseDto> fixedExpenses,
        @NotNull @Size(max = 120) Map<@Pattern(regexp = "^\\d{4}-\\d{2}$") String, @NotNull @Min(0) @Max(Won.MAX) Long> monthlyBudgets,
        @NotNull @Size(max = 120) Map<@Pattern(regexp = "^\\d{4}-\\d{2}$") String, @NotNull @Size(max = 20) Map<@NotNull @CategoryCode String, @NotNull @DecimalMin("0.0") @DecimalMax("1.0") Double>> savedGoals,
        @NotNull @Size(max = 20) List<@NotNull Category> excludedCategories,
        @Nullable @Size(max = 20) Map<@NotNull @CategoryCode String, @NotNull @Min(0) @Max(Won.MAX) Long> dailyBaseline) {

    public static UserPreferences empty() {
        return new UserPreferences(List.of(), Map.of(), Map.of(), List.of(), Map.of());
    }

    /** null 필드가 섞여 들어와도 안전하게 빈 컬렉션으로 정규화한다 */
    public static UserPreferences normalize(@Nullable UserPreferences raw) {
        if (raw == null) {
            return empty();
        }
        return new UserPreferences(
                raw.fixedExpenses() == null ? List.of() : List.copyOf(raw.fixedExpenses()),
                raw.monthlyBudgets() == null ? Map.of() : Map.copyOf(raw.monthlyBudgets()),
                raw.savedGoals() == null ? Map.of() : withKnownCategories(raw.savedGoals()),
                raw.excludedCategories() == null ? List.of() : raw.excludedCategories().stream().distinct().toList(),
                raw.dailyBaseline() == null ? Map.of() : withKnownDailyBaseline(raw.dailyBaseline()));
    }

    /**
     * 목표 안쪽 키는 카테고리만 허용한다. 검사를 넣기 전에 저장된 알 수 없는 키 때문에 조회가 깨지지 않게,
     * 읽을 때 걸러서 응답에서 뺀다.
     */
    private static Map<String, Map<String, Double>> withKnownCategories(Map<String, Map<String, Double>> goals) {
        Map<String, Map<String, Double>> result = new LinkedHashMap<>();
        goals.forEach((month, perCategory) -> {
            Map<String, Double> known = new LinkedHashMap<>();
            if (perCategory != null) {
                perCategory.forEach((category, ratio) -> {
                    if (Category.isCode(category) && ratio != null) {
                        known.put(category, ratio);
                    }
                });
            }
            result.put(month, Map.copyOf(known));
        });
        return Map.copyOf(result);
    }

    /** 시작값은 알려진 카테고리와 양수 금액만 남긴다 */
    private static Map<String, Long> withKnownDailyBaseline(Map<String, Long> baseline) {
        Map<String, Long> known = new LinkedHashMap<>();
        baseline.forEach((category, amount) -> {
            if (Category.isCode(category) && amount != null && amount > 0) {
                known.put(category, amount);
            }
        });
        return Map.copyOf(known);
    }
}

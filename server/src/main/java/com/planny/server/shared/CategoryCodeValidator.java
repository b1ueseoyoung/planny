package com.planny.server.shared;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import org.jspecify.annotations.Nullable;

class CategoryCodeValidator implements ConstraintValidator<CategoryCode, String> {

    @Override
    public boolean isValid(@Nullable String code, ConstraintValidatorContext context) {
        // 비어 있는 값은 @NotNull이 알려 준다
        return code == null || Category.isCode(code);
    }
}

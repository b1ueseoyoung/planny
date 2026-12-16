package com.planny.server.shared;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** 문자열이 {@link Category}의 소문자 코드(meal, cafe 등)인지 검사한다. Map의 키처럼 enum을 바로 쓰기 어려운 곳에 붙인다. */
@Target({ElementType.TYPE_USE, ElementType.FIELD, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
@Documented
@Constraint(validatedBy = CategoryCodeValidator.class)
public @interface CategoryCode {

    String message() default "없는 카테고리입니다";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}

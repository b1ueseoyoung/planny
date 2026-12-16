package com.planny.server.shared;

import java.io.IOException;

/**
 * 본문을 읽는 도중 한도를 넘었을 때. 스트림이 던져야 해서 IOException이고,
 * Jackson이나 Spring이 감싸도 {@link ProblemDetailsAdvice}가 원인을 찾아 413으로 답한다.
 */
class PayloadTooLargeException extends IOException {

    private final long limit;

    PayloadTooLargeException(long limit) {
        super("요청 본문이 한도(" + limit + "바이트)를 넘었습니다");
        this.limit = limit;
    }

    long limit() {
        return limit;
    }
}

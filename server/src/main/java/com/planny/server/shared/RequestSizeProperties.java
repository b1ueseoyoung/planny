package com.planny.server.shared;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.util.unit.DataSize;

/**
 * 요청 본문 크기 한도. 톰캣의 maxPostSize는 폼 본문에만 걸려서 JSON에는 따로 건다.
 *
 * @param maxBodySize 기본 한도
 * @param appDataMaxBodySize {@code /api/*}{@code /app-data}(내 데이터 전체 바꾸기)만 쓰는 한도. 거래 2만 건, 일정 5천 건까지 받는다
 */
@ConfigurationProperties("planny.request")
record RequestSizeProperties(
        @DefaultValue("256KB") DataSize maxBodySize,
        @DefaultValue("8MB") DataSize appDataMaxBodySize) {
}

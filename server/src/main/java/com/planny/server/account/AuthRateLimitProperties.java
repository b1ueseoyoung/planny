package com.planny.server.account;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * 주소(IP)별 로그인·가입 횟수 제한과 프록시·BFF 클라이언트 주소 해석 설정.
 *
 * @param loginMaxRequests 주소별 로그인 허용 횟수
 * @param loginWindow 주소별 로그인 집계 창
 * @param signupMaxRequests 주소별 가입 허용 횟수
 * @param signupWindow 주소별 가입 집계 창
 * @param maxKeys 동시에 기억하는 최대 주소 수. 넘으면 지난 항목을 치운 뒤 공용 넘침 칸으로 묶는다
 * @param bffSecret Next.js BFF가 전달하는 {@code X-Planny-Client-Ip}를 믿기 위한 공유 비밀키. 비어 있으면 헤더를 무시한다
 * @param trustedProxies {@code X-Forwarded-For}를 믿을 프록시 IP 또는 CIDR 목록 (예: {@code 10.0.0.0/8}, {@code 127.0.0.1/32})
 */
@ConfigurationProperties("planny.auth.rate-limit")
record AuthRateLimitProperties(
        @DefaultValue("30") int loginMaxRequests,
        @DefaultValue("15m") Duration loginWindow,
        @DefaultValue("10") int signupMaxRequests,
        @DefaultValue("1h") Duration signupWindow,
        @DefaultValue("10000") int maxKeys,
        @DefaultValue("") String bffSecret,
        @DefaultValue List<String> trustedProxies) {

    AuthRateLimitProperties {
        if (loginMaxRequests < 1 || signupMaxRequests < 1 || maxKeys < 1) {
            throw new IllegalArgumentException("요청 제한 횟수와 최대 키 수는 1 이상이어야 합니다.");
        }
        if (loginWindow.isZero() || loginWindow.isNegative() || signupWindow.isZero() || signupWindow.isNegative()) {
            throw new IllegalArgumentException("요청 제한 시간 창은 0보다 커야 합니다.");
        }
        trustedProxies = List.copyOf(trustedProxies);
    }
}

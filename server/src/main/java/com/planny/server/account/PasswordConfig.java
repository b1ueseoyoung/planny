package com.planny.server.account;

import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.security.authentication.password.CompromisedPasswordChecker;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
class PasswordConfig {

    @Bean
    PasswordEncoder passwordEncoder(AuthProperties properties) {
        // OWASP 권장값: Argon2id, 메모리 19 MiB, 반복 2번, 병렬 1
        var argon2 = new Argon2PasswordEncoder(16, 32, 1, 19 * 1024, 2);
        return new BoundedPasswordEncoder(argon2, Math.max(2, Runtime.getRuntime().availableProcessors()),
                properties.hashWaitTimeout());
    }

    @Bean
    CompromisedPasswordChecker compromisedPasswordChecker() {
        // 바깥 서비스가 느려도 가입이 오래 멈추지 않게 짧게만 기다린다
        var requestFactory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(1)).build());
        requestFactory.setReadTimeout(Duration.ofSeconds(2));
        // Spring Boot가 만들어 둔 빌더를 쓰면 요청 주소(해시 앞자리)가 트레이스와 메트릭에 남아서 새로 만든다
        return new LeakedPasswordChecker(RestClient.builder().requestFactory(requestFactory));
    }
}

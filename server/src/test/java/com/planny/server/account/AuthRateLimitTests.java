package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;

import com.planny.server.TestAccounts;
import com.planny.server.TestcontainersConfiguration;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {
        "planny.auth.rate-limit.login-max-requests=3",
        "planny.auth.rate-limit.signup-max-requests=2",
        "planny.auth.rate-limit.bff-secret=test-bff-secret",
        "planny.auth.rate-limit.trusted-proxies=10.0.0.0/8"
})
@AutoConfigureMockMvc
class AuthRateLimitTests {

    @Autowired
    MockMvcTester mvc;

    @Test
    void directLoginExceedingIpLimitReturns429WhileOtherIpSucceeds() {
        String ip = "198.51.100.10";
        for (int i = 0; i < 3; i++) {
            assertThat(loginFrom(ip, "nobody-" + i + "@example.com")).hasStatus(HttpStatus.UNAUTHORIZED);
        }

        var blocked = loginFrom(ip, "nobody-blocked@example.com");
        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .bodyJson().extractingPath("$.code").isEqualTo("TOO_MANY_REQUESTS");
        assertThat(blocked.getResponse().getHeader(HttpHeaders.RETRY_AFTER)).matches("\\d+");

        // 다른 클라이언트 주소는 막히지 않는다
        assertThat(loginFrom("198.51.100.11", "other@example.com")).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void directSignupExceedingIpLimitReturns429WhileOtherIpSucceeds() {
        String ip = "198.51.100.20";
        for (int i = 0; i < 2; i++) {
            assertThat(signupFrom(ip)).hasStatus(HttpStatus.CREATED);
        }

        var blocked = signupFrom(ip);
        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .bodyJson().extractingPath("$.code").isEqualTo("TOO_MANY_REQUESTS");
        assertThat(blocked.getResponse().getHeader(HttpHeaders.RETRY_AFTER)).matches("\\d+");

        assertThat(signupFrom("198.51.100.21")).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void nextBffForwardedUsersAreNotGroupedUnderSingleBffIp() {
        // 같은 Next BFF 주소에서 오더라도 비밀키와 함께 전달된 사용자 IP가 다르면 따로 센다
        String bffIp = "198.51.100.30";
        for (int i = 0; i < 5; i++) {
            var res = mvc.post().uri("/api/v1/auth/signup")
                    .with(req -> {
                        req.setRemoteAddr(bffIp);
                        return req;
                    })
                    .header(ClientAddressResolver.HEADER_BFF_SECRET, "test-bff-secret")
                    .header(ClientAddressResolver.HEADER_CLIENT_IP, "203.0.113." + (10 + i))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(signupJson())
                    .exchange();
            assertThat(res).hasStatus(HttpStatus.CREATED);
        }

        // 비밀키 없이 헤더만 꾸며 보내면 BFF 헤더를 무시하고 원격 주소 기준으로 막힌다
        String attackerIp = "198.51.100.31";
        for (int i = 0; i < 2; i++) {
            assertThat(mvc.post().uri("/api/v1/auth/signup")
                    .with(req -> {
                        req.setRemoteAddr(attackerIp);
                        return req;
                    })
                    .header(ClientAddressResolver.HEADER_CLIENT_IP, "203.0.113." + (50 + i))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(signupJson())
                    .exchange()).hasStatus(HttpStatus.CREATED);
        }
        assertThat(mvc.post().uri("/api/v1/auth/signup")
                .with(req -> {
                    req.setRemoteAddr(attackerIp);
                    return req;
                })
                .header(ClientAddressResolver.HEADER_CLIENT_IP, "203.0.113.99")
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson())
                .exchange()).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
    }

    @Test
    void trustedProxyForwardedForSeparatesClients() {
        String proxyIp = "10.20.30.40";
        for (int i = 0; i < 4; i++) {
            var res = mvc.post().uri("/api/v1/auth/signup")
                    .with(req -> {
                        req.setRemoteAddr(proxyIp);
                        return req;
                    })
                    .header("X-Forwarded-For", "203.0.113." + (100 + i))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(signupJson())
                    .exchange();
            assertThat(res).hasStatus(HttpStatus.CREATED);
        }
    }

    private MvcTestResult loginFrom(String remoteAddr, String email) {
        return mvc.post().uri("/api/v1/auth/login")
                .with(req -> {
                    req.setRemoteAddr(remoteAddr);
                    return req;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"email": "%s", "password": "wrong password"}""".formatted(email))
                .exchange();
    }

    private MvcTestResult signupFrom(String remoteAddr) {
        return mvc.post().uri("/api/v1/auth/signup")
                .with(req -> {
                    req.setRemoteAddr(remoteAddr);
                    return req;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content(signupJson())
                .exchange();
    }

    private static String signupJson() {
        return """
                {"email": "user-%s@example.com", "password": "%s"}"""
                .formatted(UUID.randomUUID(), TestAccounts.PASSWORD);
    }
}

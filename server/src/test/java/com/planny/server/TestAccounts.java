package com.planny.server;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 테스트마다 새 사용자를 만들어 테스트끼리 데이터가 섞이지 않게 한다. */
public final class TestAccounts {

    public static final String PASSWORD = "correct horse battery";

    /** 테스트에서 유출된 것으로 보는 비밀번호 */
    public static final String LEAKED_PASSWORD = "leaked password";

    private static final AtomicInteger NEXT_CLIENT = new AtomicInteger(1);

    private TestAccounts() {
    }

    public static SignedUp signUp(MockMvcTester mvc) {
        return signUp(mvc, "user-" + UUID.randomUUID() + "@example.com");
    }

    public static SignedUp signUp(MockMvcTester mvc, String email) {
        String remoteAddr = nextTestIp();
        MvcTestResult result = mvc.post().uri("/api/v1/auth/signup")
                .with(request -> {
                    request.setRemoteAddr(remoteAddr);
                    return request;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"email": "%s", "password": "%s"}""".formatted(email, PASSWORD))
                .exchange();
        assertThat(result).hasStatus(HttpStatus.CREATED);
        String body = new String(result.getResponse().getContentAsByteArray(), StandardCharsets.UTF_8);
        return new SignedUp(email, JsonPath.read(body, "$.accessToken"), JsonPath.read(body, "$.refreshToken"));
    }

    private static String nextTestIp() {
        int n = NEXT_CLIENT.getAndIncrement();
        int octet3 = (n / 250) % 256;
        int octet4 = (n % 250) + 1;
        return "198.18." + octet3 + "." + octet4;
    }

    public record SignedUp(String email, String accessToken, String refreshToken) {

        public String bearer() {
            return "Bearer " + accessToken;
        }
    }
}

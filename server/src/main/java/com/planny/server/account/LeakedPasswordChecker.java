package com.planny.server.account;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.authentication.password.CompromisedPasswordChecker;
import org.springframework.security.authentication.password.CompromisedPasswordDecision;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * 다른 서비스에서 유출된 비밀번호인지 Have I Been Pwned에 물어본다.
 *
 * <p>비밀번호는 보내지 않는다. SHA-1 해시의 앞 5자리만 보내면 앞자리가 같은 해시 목록이 오고, 나머지는 여기서 비교한다.
 * 서비스가 답하지 않으면 가입을 막지 않고 검사를 건너뛴다.
 *
 * <p>Spring Security의 HaveIBeenPwnedRestApiPasswordChecker는 요청에 실패하면 주소를 오류 로그에 남긴다.
 * 그 주소에 해시 앞자리가 들어 있어서 쓰지 않는다.
 */
class LeakedPasswordChecker implements CompromisedPasswordChecker {

    private static final Logger log = LoggerFactory.getLogger(LeakedPasswordChecker.class);

    private static final int PREFIX_LENGTH = 5;

    private final RestClient restClient;

    LeakedPasswordChecker(RestClient.Builder restClient) {
        this.restClient = restClient
                .baseUrl("https://api.pwnedpasswords.com")
                // 응답 크기로 어느 앞자리를 물었는지 짐작하지 못하게 가짜 줄을 섞어 받는다
                .defaultHeader("Add-Padding", "true")
                .build();
    }

    @Override
    public CompromisedPasswordDecision check(@Nullable String password) {
        return new CompromisedPasswordDecision(password != null && isLeaked(password));
    }

    private boolean isLeaked(String password) {
        String hash = sha1(password);
        String suffix = hash.substring(PREFIX_LENGTH);
        try {
            String body = restClient.get().uri("/range/{prefix}", hash.substring(0, PREFIX_LENGTH))
                    .retrieve().body(String.class);
            // 한 줄은 "해시 나머지:유출 횟수"이고, 섞여 온 가짜 줄은 횟수가 0이다
            return body != null
                    && body.lines().anyMatch(line -> line.startsWith(suffix + ":") && !line.endsWith(":0"));
        }
        catch (RestClientException ex) {
            // 예외 메시지에는 해시 앞자리가 든 주소가 있어서 종류만 남긴다
            log.warn("유출 비밀번호 검사 서비스를 쓸 수 없어 검사를 건너뜁니다. 원인={}", ex.getClass().getSimpleName());
            return false;
        }
    }

    private static String sha1(String password) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-1").digest(password.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().withUpperCase().formatHex(hash);
        }
        catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-1을 쓸 수 없습니다.", ex);
        }
    }
}

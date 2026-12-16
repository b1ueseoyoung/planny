package com.planny.server.shared;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.planny.server.TestcontainersConfiguration;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

/**
 * 실제 서버(톰캣)에 HTTP로 보내서 본문 크기 한도를 확인한다. MockMvc로는 chunked 전송과
 * Jackson이 읽는 도중 난 예외를 감싸는 경로를 재현할 수 없다.
 */
@Import(TestcontainersConfiguration.class)
// app-data 한도는 테스트에서만 1MB로 낮춘다. 8MB를 보내면 서버가 413으로 답하고 연결을 닫을 때 클라이언트의 쓰기가 끊긴다
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "planny.request.app-data-max-body-size=1MB")
class RequestSizeLimitTests {

    private static final int OVER_DEFAULT = 300 * 1024;

    @LocalServerPort
    int port;

    private final HttpClient client = HttpClient.newHttpClient();

    @Test
    void hasDocumentedDefaultsWhenNotConfigured() {
        // 테스트는 app-data 한도를 낮춰서 돌리므로 기본값은 설정 없이 바인딩해서 본다
        var bound = new Binder(new MapConfigurationPropertySource(Map.of()))
                .bindOrCreate("planny.request", RequestSizeProperties.class);

        assertThat(bound.maxBodySize().toBytes()).isEqualTo(256 * 1024);
        assertThat(bound.appDataMaxBodySize().toBytes()).isEqualTo(8 * 1024 * 1024);
    }

    @Test
    void rejectsDeclaredContentLengthOverLimitBeforeAuthentication() throws Exception {
        // 토큰 없이도 인증보다 먼저 413이다 (401이 아니다)
        var response = send("PUT", "/api/v1/me/preferences", null, BodyPublishers.ofString(padded(OVER_DEFAULT)));

        assertTooLarge(response);
    }

    @Test
    void rejectsChunkedBodyThatGrowsOverLimit() throws Exception {
        String token = signUp();
        // 길이를 모르는 스트림이라 chunked로 나간다. 읽는 도중 한도를 넘는다
        var body = BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(
                padded(OVER_DEFAULT).getBytes(StandardCharsets.UTF_8)));

        var response = send("PUT", "/api/v1/me/preferences", token, body);

        assertTooLarge(response);
    }

    @Test
    void appDataAllowsBodiesOverDefaultLimit() throws Exception {
        String token = signUp();
        StringBuilder transactions = new StringBuilder();
        for (int i = 0; i < 3_000; i++) {
            if (i > 0) {
                transactions.append(',');
            }
            transactions.append("""
                    {"id":"tx_%d","date":"2026-12-01","amount":1000,"category":"meal","merchant":"%s"}"""
                    .formatted(i, "a".repeat(90)));
        }
        String json = """
                {"userName":"나","budget":1000000,"transactions":[%s],"events":[]}""".formatted(transactions);
        assertThat(json.getBytes(StandardCharsets.UTF_8).length).isGreaterThan(OVER_DEFAULT);

        var response = send("PUT", "/api/v1/app-data", token, BodyPublishers.ofString(json));

        assertThat(response.statusCode()).isEqualTo(200);
    }

    @Test
    void appDataStillHasItsOwnLimit() throws Exception {
        String token = signUp();
        var body = BodyPublishers.ofString(padded(1100 * 1024));

        assertTooLarge(send("PUT", "/api/v1/app-data", token, body));
    }

    @Test
    void biggerLimitIsNotAppliedToLookAlikePaths() throws Exception {
        String token = signUp();
        // 인코딩한 주소, 경로 변수가 붙은 주소는 app-data 한도를 받지 못한다
        for (String path : new String[] {"/api/v1/app%2Ddata", "/api/v1/app-data;x=1", "/api/v1/app-data/",
                "/api/v1/me/preferences"}) {
            var response = send("PUT", path, token, BodyPublishers.ofString(padded(OVER_DEFAULT)));

            assertThat(response.statusCode()).as(path).isEqualTo(413);
        }
    }

    private static void assertTooLarge(HttpResponse<String> response) {
        assertThat(response.statusCode()).isEqualTo(413);
        assertThat(response.headers().firstValue("Content-Type").orElse("")).startsWith("application/problem+json");
        assertThat((String) JsonPath.read(response.body(), "$.code")).isEqualTo("PAYLOAD_TOO_LARGE");
        assertThat((Integer) JsonPath.read(response.body(), "$.status")).isEqualTo(413);
    }

    /** 문법은 맞는 JSON인데 크기만 큰 본문 */
    private static String padded(int bytes) {
        return "{\"fixedExpenses\":[],\"padding\":\"" + "a".repeat(bytes) + "\"}";
    }

    private String signUp() throws IOException, InterruptedException {
        String email = "user-" + UUID.randomUUID() + "@example.com";
        var response = client.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/v1/auth/signup"))
                .header("Content-Type", "application/json")
                .POST(BodyPublishers.ofString("""
                        {"email": "%s", "password": "correct horse battery"}""".formatted(email)))
                .build(), BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(201);
        return JsonPath.read(response.body(), "$.accessToken");
    }

    private HttpResponse<String> send(String method, String path, @Nullable String token, HttpRequest.BodyPublisher body)
            throws IOException, InterruptedException {
        var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .method(method, body);
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        return client.send(request.build(), BodyHandlers.ofString());
    }
}

package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.net.http.HttpTimeoutException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.ResponseCreator;
import org.springframework.web.client.RestClient;

/** 바깥 서비스에 무엇을 보내고, 답이 없을 때 어떻게 하는지 본다. 실제 서비스에는 요청하지 않는다. */
@ExtendWith(OutputCaptureExtension.class)
class LeakedPasswordCheckerTests {

    // "password"의 SHA-1은 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
    private static final String PREFIX = "5BAA6";

    private static final String SUFFIX = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";

    private static final String OTHER_LINE = "003D68EB55068C33ACE09247EE4C639306B:29\r\n";

    private final RestClient.Builder restClient = RestClient.builder();

    private final MockRestServiceServer service = MockRestServiceServer.bindTo(restClient).build();

    private final LeakedPasswordChecker checker = new LeakedPasswordChecker(restClient);

    @Test
    void sendsOnlyTheFirstFiveCharactersOfTheHash() {
        answer(text(OTHER_LINE + SUFFIX + ":52373976\r\n"));

        assertThat(checker.check("password").isCompromised()).isTrue();

        service.verify();
    }

    @Test
    void passwordNotInTheListIsAllowed() {
        answer(text(OTHER_LINE));

        assertThat(checker.check("password").isCompromised()).isFalse();
    }

    @Test
    void paddingLinesAreIgnored() {
        answer(text(OTHER_LINE + SUFFIX + ":0\r\n"));

        assertThat(checker.check("password").isCompromised()).isFalse();
    }

    @Test
    void timeoutSkipsTheCheckWithoutLoggingTheHash(CapturedOutput output) {
        answer(withException(new HttpTimeoutException("request timed out")));

        assertThat(checker.check("password").isCompromised()).isFalse();

        assertThat(output.getAll()).contains("검사를 건너뜁니다").doesNotContain(PREFIX);
    }

    @Test
    void errorResponseSkipsTheCheckWithoutLoggingTheHash(CapturedOutput output) {
        answer(withStatus(HttpStatus.SERVICE_UNAVAILABLE));

        assertThat(checker.check("password").isCompromised()).isFalse();

        assertThat(output.getAll()).contains("검사를 건너뜁니다").doesNotContain(PREFIX);
    }

    private void answer(ResponseCreator response) {
        service.expect(requestTo("https://api.pwnedpasswords.com/range/" + PREFIX))
                .andExpect(header("Add-Padding", "true"))
                .andRespond(response);
    }

    private static ResponseCreator text(String body) {
        return withSuccess(body, MediaType.TEXT_PLAIN);
    }
}

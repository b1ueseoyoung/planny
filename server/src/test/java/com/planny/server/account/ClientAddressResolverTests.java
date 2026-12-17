package com.planny.server.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class ClientAddressResolverTests {

    @Test
    void normalizesIpv4Ipv6AndInvalidAddresses() {
        assertThat(ClientAddressResolver.normalize("203.0.113.42")).isEqualTo("203.0.113.42");
        assertThat(ClientAddressResolver.normalize(" 203.0.113.42:54321 ")).isEqualTo("203.0.113.42");
        assertThat(ClientAddressResolver.normalize("::ffff:203.0.113.42")).isEqualTo("203.0.113.42");
        assertThat(ClientAddressResolver.normalize("::ffff:cb00:712a")).isEqualTo("203.0.113.42");
        assertThat(ClientAddressResolver.normalize("2001:db8:1:2:aaaa:bbbb:cccc:dddd"))
                .isEqualTo("2001:db8:1:2::/64");
        assertThat(ClientAddressResolver.normalize("[2001:DB8:1:2::1]:443"))
                .isEqualTo("2001:db8:1:2::/64");
        assertThat(ClientAddressResolver.normalize("2001:db8:1:2::"))
                .isEqualTo("2001:db8:1:2::/64");
        assertThat(ClientAddressResolver.normalize("fe80::1%eth0"))
                .isEqualTo("fe80:0:0:0::/64");

        assertThat(ClientAddressResolver.normalize(null)).isEqualTo(ClientAddressResolver.UNKNOWN_ADDRESS);
        assertThat(ClientAddressResolver.normalize("")).isEqualTo(ClientAddressResolver.UNKNOWN_ADDRESS);
        assertThat(ClientAddressResolver.normalize("not-an-ip")).isEqualTo(ClientAddressResolver.UNKNOWN_ADDRESS);
        assertThat(ClientAddressResolver.normalize("999.1.1.1")).isEqualTo(ClientAddressResolver.UNKNOWN_ADDRESS);
        assertThat(ClientAddressResolver.normalize("1::2::3")).isEqualTo(ClientAddressResolver.UNKNOWN_ADDRESS);
        assertThat(ClientAddressResolver.normalize("a".repeat(100))).isEqualTo(ClientAddressResolver.UNKNOWN_ADDRESS);
    }

    @Test
    void ignoresSpoofedHeadersFromUntrustedDirectClient() {
        var resolver = resolver("", List.of());
        var req = request("198.51.100.7");
        req.addHeader("X-Forwarded-For", "1.1.1.1");
        req.addHeader(ClientAddressResolver.HEADER_CLIENT_IP, "2.2.2.2");
        req.addHeader(ClientAddressResolver.HEADER_BFF_SECRET, "anything");

        assertThat(resolver.resolve(req)).isEqualTo("198.51.100.7");
    }

    @Test
    void usesBffClientIpHeaderOnlyWhenSecretMatches() {
        var resolver = resolver("bff-shared-secret", List.of());

        var valid = request("198.51.100.99");
        valid.addHeader(ClientAddressResolver.HEADER_BFF_SECRET, "bff-shared-secret");
        valid.addHeader(ClientAddressResolver.HEADER_CLIENT_IP, "203.0.113.15");
        assertThat(resolver.resolve(valid)).isEqualTo("203.0.113.15");

        var wrongSecret = request("198.51.100.99");
        wrongSecret.addHeader(ClientAddressResolver.HEADER_BFF_SECRET, "wrong-secret");
        wrongSecret.addHeader(ClientAddressResolver.HEADER_CLIENT_IP, "203.0.113.15");
        assertThat(resolver.resolve(wrongSecret)).isEqualTo("198.51.100.99");

        var missingIp = request("198.51.100.99");
        missingIp.addHeader(ClientAddressResolver.HEADER_BFF_SECRET, "bff-shared-secret");
        assertThat(resolver.resolve(missingIp)).isEqualTo("198.51.100.99");
    }

    @Test
    void trustsForwardedForOnlyFromConfiguredTrustedProxies() {
        var resolver = resolver("", List.of("10.0.0.0/8", "127.0.0.1/32", "fc00::/7"));

        // 신뢰 프록시에서 오면 오른쪽에서 신뢰 프록시를 건너뛴 첫 실제 클라이언트 주소를 쓴다
        var proxied = request("10.1.2.3");
        proxied.addHeader("X-Forwarded-For", "9.9.9.9, 203.0.113.20, 10.9.8.7");
        assertThat(resolver.resolve(proxied)).isEqualTo("203.0.113.20");

        // IPv4-mapped IPv6 remoteAddr도 IPv4 CIDR과 매칭된다
        var mapped = request("::ffff:127.0.0.1");
        mapped.addHeader("X-Forwarded-For", "203.0.113.21");
        assertThat(resolver.resolve(mapped)).isEqualTo("203.0.113.21");

        // IPv6 신뢰 프록시도 CIDR로 매칭된다
        var v6Proxy = request("fd12:3456::1");
        v6Proxy.addHeader("X-Forwarded-For", "2001:db8:a:b::99");
        assertThat(resolver.resolve(v6Proxy)).isEqualTo("2001:db8:a:b::/64");

        // 신뢰하지 않는 원격 주소가 보낸 X-Forwarded-For는 무시한다
        var untrusted = request("198.51.100.5");
        untrusted.addHeader("X-Forwarded-For", "203.0.113.22");
        assertThat(resolver.resolve(untrusted)).isEqualTo("198.51.100.5");

        // 신뢰 프록시가 붙인 가장 오른쪽 값이 이상하면 왼쪽의 꾸며진 값으로 넘어가지 않는다
        var malformed = request("10.1.2.3");
        malformed.addHeader("X-Forwarded-For", "203.0.113.22, not-an-ip");
        assertThat(resolver.resolve(malformed)).isEqualTo(ClientAddressResolver.UNKNOWN_ADDRESS);
    }

    @Test
    void rejectsInvalidTrustedProxyConfiguration() {
        assertThatThrownBy(() -> resolver("", List.of("not-a-cidr")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> resolver("", List.of("10.0.0.0/33")))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static ClientAddressResolver resolver(String bffSecret, List<String> trustedProxies) {
        return new ClientAddressResolver(new AuthRateLimitProperties(
                30, Duration.ofMinutes(15), 10, Duration.ofHours(1), 10_000, bffSecret, trustedProxies));
    }

    private static MockHttpServletRequest request(String remoteAddr) {
        var req = new MockHttpServletRequest();
        req.setRemoteAddr(remoteAddr);
        return req;
    }
}

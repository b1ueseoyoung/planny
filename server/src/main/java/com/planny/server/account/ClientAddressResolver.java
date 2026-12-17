package com.planny.server.account;

import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

/**
 * 주소별 제한에 쓸 클라이언트 IP 키를 해석한다.
 *
 * <p>직접 연결한 클라이언트가 {@code X-Forwarded-For}나 {@code X-Planny-Client-Ip}를 꾸며 보내도
 * 무시하고 {@link HttpServletRequest#getRemoteAddr()}를 쓴다(운영 Cloud Run 뒤에서는 톰캣의
 * {@code server.request.header.forwarded.strategy=web-server}가 내부 프록시 헤더를 이미 반영한다).
 *
 * <p>Next.js BFF를 거친 요청이 모두 BFF 서버 주소 하나로 묶이지 않도록 두 가지 안전한 전달 경로를 지원한다.
 * <ol>
 *   <li>공유 비밀키({@code planny.auth.rate-limit.bff-secret}): {@code X-Planny-Bff-Secret}이 상수 시간 비교로
 *       일치할 때만 {@code X-Planny-Client-Ip}를 믿는다. Vercel처럼 BFF의 아웃바운드 IP가 고정되지 않는 환경에서도 안전하다.</li>
 *   <li>신뢰 프록시 목록({@code planny.auth.rate-limit.trusted-proxies}): {@code remoteAddr}가 목록의 IP/CIDR에
 *       속할 때만 {@code X-Forwarded-For}의 오른쪽에서부터 신뢰 프록시를 건너뛴 첫 주소를 쓴다.</li>
 * </ol>
 */
@Component
class ClientAddressResolver {

    static final String HEADER_BFF_SECRET = "X-Planny-Bff-Secret";

    static final String HEADER_CLIENT_IP = "X-Planny-Client-Ip";

    static final String UNKNOWN_ADDRESS = "unknown";

    private static final int MAX_ADDRESS_LENGTH = 64;

    private static final int MAX_FORWARDED_HEADER_LENGTH = 2048;

    private final byte @Nullable [] bffSecretBytes;

    private final List<CidrBlock> trustedProxies;

    ClientAddressResolver(AuthRateLimitProperties properties) {
        String secret = properties.bffSecret().strip();
        this.bffSecretBytes = secret.isEmpty() ? null : secret.getBytes(StandardCharsets.UTF_8);
        List<CidrBlock> parsed = new ArrayList<>();
        for (String entry : properties.trustedProxies()) {
            String trimmed = entry.strip();
            if (!trimmed.isEmpty()) {
                parsed.add(CidrBlock.parse(trimmed));
            }
        }
        this.trustedProxies = List.copyOf(parsed);
    }

    String resolve(HttpServletRequest request) {
        if (bffSecretBytes != null) {
            String presentedSecret = request.getHeader(HEADER_BFF_SECRET);
            if (presentedSecret != null && MessageDigest.isEqual(
                    bffSecretBytes, presentedSecret.getBytes(StandardCharsets.UTF_8))) {
                String forwardedClient = request.getHeader(HEADER_CLIENT_IP);
                if (forwardedClient != null && !forwardedClient.isBlank()) {
                    return normalize(forwardedClient);
                }
            }
        }

        String remoteAddr = request.getRemoteAddr();
        if (!trustedProxies.isEmpty() && isTrustedProxy(remoteAddr)) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank() && forwarded.length() <= MAX_FORWARDED_HEADER_LENGTH) {
                String resolved = resolveFromForwardedFor(forwarded);
                if (resolved != null) {
                    return resolved;
                }
            }
        }
        return normalize(remoteAddr);
    }

    private @Nullable String resolveFromForwardedFor(String header) {
        List<String> parts = splitChar(header, ',');
        String lastValidTrusted = null;
        for (int i = parts.size() - 1; i >= 0; i--) {
            String candidate = parts.get(i).strip();
            byte @Nullable [] bytes = parseAddressBytes(stripDecoration(candidate));
            if (bytes == null) {
                // 신뢰 프록시가 붙인 자리에 이상한 값이 있으면 왼쪽의 꾸며진 값으로 넘어가지 않고 unknown으로 모은다
                return UNKNOWN_ADDRESS;
            }
            if (!matchesAnyTrusted(bytes)) {
                return formatNormalized(bytes);
            }
            lastValidTrusted = formatNormalized(bytes);
        }
        return lastValidTrusted;
    }

    private boolean isTrustedProxy(@Nullable String rawAddress) {
        byte @Nullable [] bytes = parseAddressBytes(stripDecoration(rawAddress));
        return bytes != null && matchesAnyTrusted(bytes);
    }

    private boolean matchesAnyTrusted(byte[] addressBytes) {
        byte[] canonical = unwrapIpv4Mapped(addressBytes);
        for (CidrBlock block : trustedProxies) {
            if (block.matches(canonical)) {
                return true;
            }
        }
        return false;
    }

    /** 주소 문자열을 제한 키로 정규화한다. IPv4는 그대로, IPv4-mapped IPv6는 IPv4로, IPv6는 /64로 묶는다. */
    static String normalize(@Nullable String raw) {
        byte @Nullable [] bytes = parseAddressBytes(stripDecoration(raw));
        return bytes == null ? UNKNOWN_ADDRESS : formatNormalized(bytes);
    }

    private static String formatNormalized(byte[] bytes) {
        byte[] canonical = unwrapIpv4Mapped(bytes);
        if (canonical.length == 4) {
            return Byte.toUnsignedInt(canonical[0]) + "."
                    + Byte.toUnsignedInt(canonical[1]) + "."
                    + Byte.toUnsignedInt(canonical[2]) + "."
                    + Byte.toUnsignedInt(canonical[3]);
        }
        StringBuilder sb = new StringBuilder(32);
        for (int i = 0; i < 4; i++) {
            if (i > 0) {
                sb.append(':');
            }
            int group = (Byte.toUnsignedInt(canonical[i * 2]) << 8) | Byte.toUnsignedInt(canonical[i * 2 + 1]);
            sb.append(Integer.toHexString(group));
        }
        sb.append("::/64");
        return sb.toString();
    }

    private static byte[] unwrapIpv4Mapped(byte[] bytes) {
        if (bytes.length != 16) {
            return bytes;
        }
        for (int i = 0; i < 10; i++) {
            if (bytes[i] != 0) {
                return bytes;
            }
        }
        if (bytes[10] != (byte) 0xff || bytes[11] != (byte) 0xff) {
            return bytes;
        }
        return new byte[] {bytes[12], bytes[13], bytes[14], bytes[15]};
    }

    private static @Nullable String stripDecoration(@Nullable String raw) {
        if (raw == null) {
            return null;
        }
        String text = raw.strip();
        if (text.isEmpty() || text.length() > MAX_ADDRESS_LENGTH) {
            return null;
        }
        if (text.startsWith("[")) {
            int close = text.indexOf(']');
            if (close < 2) {
                return null;
            }
            String rest = text.substring(close + 1);
            if (!rest.isEmpty() && (!rest.startsWith(":") || !isDigits(rest.substring(1)))) {
                return null;
            }
            text = text.substring(1, close);
        }
        else {
            int firstColon = text.indexOf(':');
            if (firstColon > 0 && firstColon == text.lastIndexOf(':')) {
                String port = text.substring(firstColon + 1);
                if (!isDigits(port)) {
                    return null;
                }
                text = text.substring(0, firstColon);
            }
        }
        int zone = text.indexOf('%');
        if (zone >= 0) {
            text = text.substring(0, zone);
        }
        return text.isEmpty() ? null : text;
    }

    private static byte @Nullable [] parseAddressBytes(@Nullable String stripped) {
        if (stripped == null) {
            return null;
        }
        byte @Nullable [] v4 = parseIpv4(stripped);
        if (v4 != null) {
            return v4;
        }
        return parseIpv6(stripped);
    }

    private static byte @Nullable [] parseIpv4(String text) {
        List<String> parts = splitChar(text, '.');
        if (parts.size() != 4) {
            return null;
        }
        byte[] result = new byte[4];
        for (int i = 0; i < 4; i++) {
            String part = parts.get(i);
            if (part.isEmpty() || part.length() > 3 || !isDigits(part)) {
                return null;
            }
            int value = Integer.parseInt(part);
            if (value > 255) {
                return null;
            }
            result[i] = (byte) value;
        }
        return result;
    }

    private static byte @Nullable [] parseIpv6(String text) {
        String s = text;
        int lastColon = s.lastIndexOf(':');
        if (lastColon < 0) {
            return null;
        }
        String afterLastColon = s.substring(lastColon + 1);
        if (afterLastColon.indexOf('.') >= 0) {
            byte @Nullable [] v4 = parseIpv4(afterLastColon);
            if (v4 == null) {
                return null;
            }
            int hi = (Byte.toUnsignedInt(v4[0]) << 8) | Byte.toUnsignedInt(v4[1]);
            int lo = (Byte.toUnsignedInt(v4[2]) << 8) | Byte.toUnsignedInt(v4[3]);
            s = s.substring(0, lastColon + 1) + Integer.toHexString(hi) + ":" + Integer.toHexString(lo);
        }

        int[] groups = new int[8];
        int doubleColon = s.indexOf("::");
        if (doubleColon >= 0) {
            if (s.indexOf("::", doubleColon + 2) >= 0) {
                return null;
            }
            String left = s.substring(0, doubleColon);
            String right = s.substring(doubleColon + 2);
            List<String> head = left.isEmpty() ? List.of() : splitChar(left, ':');
            List<String> tail = right.isEmpty() ? List.of() : splitChar(right, ':');
            int missing = 8 - head.size() - tail.size();
            if (missing < 1) {
                return null;
            }
            int idx = 0;
            for (String g : head) {
                int parsed = parseHexGroup(g);
                if (parsed < 0) {
                    return null;
                }
                groups[idx++] = parsed;
            }
            idx += missing;
            for (String g : tail) {
                int parsed = parseHexGroup(g);
                if (parsed < 0) {
                    return null;
                }
                groups[idx++] = parsed;
            }
        }
        else {
            List<String> parts = splitChar(s, ':');
            if (parts.size() != 8) {
                return null;
            }
            for (int i = 0; i < 8; i++) {
                int parsed = parseHexGroup(parts.get(i));
                if (parsed < 0) {
                    return null;
                }
                groups[i] = parsed;
            }
        }

        byte[] bytes = new byte[16];
        for (int i = 0; i < 8; i++) {
            bytes[i * 2] = (byte) (groups[i] >>> 8);
            bytes[i * 2 + 1] = (byte) groups[i];
        }
        return bytes;
    }

    private static int parseHexGroup(String group) {
        if (group.isEmpty() || group.length() > 4) {
            return -1;
        }
        int value = 0;
        for (int i = 0; i < group.length(); i++) {
            char c = group.charAt(i);
            int digit;
            if (c >= '0' && c <= '9') {
                digit = c - '0';
            }
            else if (c >= 'a' && c <= 'f') {
                digit = 10 + (c - 'a');
            }
            else if (c >= 'A' && c <= 'F') {
                digit = 10 + (c - 'A');
            }
            else {
                return -1;
            }
            value = (value << 4) | digit;
        }
        return value;
    }

    private static boolean isDigits(String s) {
        if (s.isEmpty()) {
            return false;
        }
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < '0' || c > '9') {
                return false;
            }
        }
        return true;
    }

    private static List<String> splitChar(String text, char delimiter) {
        List<String> parts = new ArrayList<>();
        int start = 0;
        int pos;
        while ((pos = text.indexOf(delimiter, start)) >= 0) {
            parts.add(text.substring(start, pos));
            start = pos + 1;
        }
        parts.add(text.substring(start));
        return parts;
    }

    private static final class CidrBlock {

        private final byte[] network;

        private final int prefixLength;

        private CidrBlock(byte[] network, int prefixLength) {
            this.network = network;
            this.prefixLength = prefixLength;
        }

        static CidrBlock parse(String raw) {
            int slash = raw.indexOf('/');
            String ipPart = slash >= 0 ? raw.substring(0, slash).strip() : raw.strip();
            byte @Nullable [] rawBytes = parseAddressBytes(stripDecoration(ipPart));
            if (rawBytes == null) {
                throw new IllegalArgumentException("올바르지 않은 신뢰 프록시 주소입니다: " + raw);
            }
            byte[] canonical = unwrapIpv4Mapped(rawBytes);
            int maxPrefix = canonical.length * 8;
            int prefix;
            if (slash >= 0) {
                String prefixPart = raw.substring(slash + 1).strip();
                if (!isDigits(prefixPart) || prefixPart.length() > 3) {
                    throw new IllegalArgumentException("올바르지 않은 CIDR 프리픽스입니다: " + raw);
                }
                prefix = Integer.parseInt(prefixPart);
                if (prefix > maxPrefix) {
                    throw new IllegalArgumentException("CIDR 프리픽스가 범위를 넘었습니다: " + raw);
                }
            }
            else {
                prefix = maxPrefix;
            }
            return new CidrBlock(canonical, prefix);
        }

        boolean matches(byte[] candidate) {
            if (candidate.length != network.length) {
                return false;
            }
            int fullBytes = prefixLength / 8;
            for (int i = 0; i < fullBytes; i++) {
                if (candidate[i] != network[i]) {
                    return false;
                }
            }
            int remainder = prefixLength % 8;
            if (remainder > 0) {
                int mask = (0xff << (8 - remainder)) & 0xff;
                return (Byte.toUnsignedInt(candidate[fullBytes]) & mask)
                        == (Byte.toUnsignedInt(network[fullBytes]) & mask);
            }
            return true;
        }
    }
}

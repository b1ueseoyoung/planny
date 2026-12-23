package com.planny.server.account;

import com.planny.server.shared.UuidV7;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 리프레시 토큰은 한 번 쓰면 새 토큰으로 바뀐다(rotation).
 *
 * <p>모바일 통신이 응답 도중 끊겨 클라이언트가 새 토큰을 못 받았을 때를 대비해,
 * 처음 바꾼 뒤 짧은 유예 시간({@link AuthProperties#refreshRetryGrace}, 기본 30초) 안에 같은 토큰이 다시 오고
 * 직전 후속 토큰이 아직 한 번도 쓰이지 않았으면 직전 후속 토큰을 폐기하고 새 토큰을 다시 발급한다.
 * 유예 시간이 지났거나 후속 토큰이 이미 쓰였거나, 대체돼 폐기된 후속 토큰이 다시 오면
 * 탈취로 보고 같은 로그인(family)의 토큰을 모두 폐기한다.
 */
@Service
class RefreshTokenService {

    private static final Logger log = LoggerFactory.getLogger(RefreshTokenService.class);

    private static final SecureRandom RANDOM = new SecureRandom();

    private final RefreshTokenRepository tokens;

    private final AuthProperties properties;

    private final Clock clock;

    RefreshTokenService(RefreshTokenRepository tokens, AuthProperties properties, Clock clock) {
        this.tokens = tokens;
        this.properties = properties;
        this.clock = clock;
    }

    /** 새로 로그인할 때 새 계열(family)을 시작한다. 이 사용자의 만료된 토큰은 이때 지운다. */
    @Transactional
    IssuedRefreshToken startFamily(UUID userId) {
        Instant now = clock.instant();
        tokens.deleteExpired(userId, now);
        return issue(userId, UuidV7.generate(), now).toIssued();
    }

    /** 이 사용자의 로그인을 모든 기기에서 끝내고, 요청한 기기에만 새 계열을 시작한다. */
    @Transactional
    IssuedRefreshToken endAllAndStartFamily(UUID userId) {
        Instant now = clock.instant();
        tokens.revokeAll(userId, now);
        // 다른 기기가 마침 토큰을 바꾸는 중이었다면 위 문장은 그 일이 끝나기를 기다리지만,
        // 기다리는 사이에 생긴 새 토큰은 보지 못한다. 한 번 더 폐기해서 그 토큰까지 막는다.
        tokens.revokeAll(userId, now);
        return issue(userId, UuidV7.generate(), now).toIssued();
    }

    /** 쓸 수 있는 토큰이면 새 토큰으로 바꾼다. 폐기 내용이 커밋되도록 실패해도 예외를 던지지 않는다. */
    @Transactional
    RotationResult rotate(String rawToken) {
        Optional<RefreshToken> found = tokens.findByTokenHash(hash(rawToken));
        if (found.isEmpty()) {
            return new RotationResult.Rejected();
        }
        RefreshToken token = found.get();
        Instant now = clock.instant();
        if (token.isRevoked()) {
            // 유예 재시도로 대체돼 폐기된 후속 토큰이 뒤늦게 오면 두 주체가 세션을 나눠 가진 상태이므로 계열 전체를 폐기한다.
            // 로그아웃 등으로 이미 전체가 폐기된 경우라면 0행이 갱신되어 그대로 끝난다.
            return tokens.revokeFamily(token.getFamilyId(), now) > 0
                    ? new RotationResult.ReuseDetected(token.getUserId()) : new RotationResult.Rejected();
        }
        if (token.isUsed()) {
            Optional<IssuedRefreshToken> retried = retryWithinGrace(token, now);
            if (retried.isPresent()) {
                return new RotationResult.Rotated(retried.get());
            }
            // 로그아웃 등으로 이미 모두 폐기된 뒤라면 새로 끊긴 로그인이 없으므로 탈취로 남기지 않는다
            return tokens.revokeFamily(token.getFamilyId(), now) > 0
                    ? new RotationResult.ReuseDetected(token.getUserId()) : new RotationResult.Rejected();
        }
        if (!token.isUsableAt(now)) {
            return new RotationResult.Rejected();
        }
        Issued next = issue(token.getUserId(), token.getFamilyId(), now);
        token.markUsed(now, next.entity().getId());
        return new RotationResult.Rotated(next.toIssued());
    }

    /**
     * 응답을 놓친 클라이언트의 재시도 처리.
     * 잠금 순서는 항상 이전 토큰 → 최신 후속 토큰(생성 순)이라 교착이 생기지 않는다.
     */
    private Optional<IssuedRefreshToken> retryWithinGrace(RefreshToken token, Instant now) {
        Duration grace = properties.refreshRetryGrace();
        Instant usedAt = token.getUsedAt();
        UUID replacedBy = token.getReplacedBy();
        if (grace.isZero() || grace.isNegative() || usedAt == null || replacedBy == null
                || token.isExpiredAt(now) || !now.isBefore(usedAt.plus(grace))) {
            return Optional.empty();
        }
        Optional<RefreshToken> foundSuccessor = tokens.findByIdForUpdate(replacedBy);
        if (foundSuccessor.isEmpty()) {
            return Optional.empty();
        }
        RefreshToken successor = foundSuccessor.get();
        if (successor.isUsed() || successor.isRevoked()) {
            return Optional.empty();
        }
        // 직전에 만들었지만 클라이언트가 받지 못한 후속 토큰은 폐기해 계열 안에 활성 토큰이 항상 하나만 남게 한다.
        // usedAt은 처음 쓴 시각 그대로 두므로 재시도로 유예 시간이 연장되지 않는다.
        successor.revoke(now);
        Issued replacement = issue(token.getUserId(), token.getFamilyId(), now);
        token.replaceSuccessor(replacement.entity().getId());
        log.info("유예 시간 내 리프레시 토큰 재시도로 새 토큰을 발급했습니다. userId={}", token.getUserId());
        return Optional.of(replacement.toIssued());
    }

    /** 로그아웃: 이 토큰과 같은 로그인에서 이어진 토큰을 모두 폐기한다. 없는 토큰이어도 그대로 끝낸다. */
    @Transactional
    void revokeFamilyOf(String rawToken) {
        tokens.findByTokenHash(hash(rawToken))
                .ifPresent(token -> tokens.revokeFamily(token.getFamilyId(), clock.instant()));
    }

    /** 모든 사용자의 만료된 토큰을 지우고 지운 수를 돌려준다. 만료된 토큰은 어차피 쓸 수 없다. */
    @Transactional
    int deleteExpired() {
        return tokens.deleteAllExpired(clock.instant());
    }

    private Issued issue(UUID userId, UUID familyId, Instant now) {
        byte[] random = new byte[32];
        RANDOM.nextBytes(random);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        RefreshToken entity = tokens.save(new RefreshToken(userId, familyId, hash(rawToken),
                now.plus(properties.refreshTokenTtl())));
        return new Issued(entity, rawToken);
    }

    static byte[] hash(String rawToken) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(rawToken.getBytes(StandardCharsets.UTF_8));
        }
        catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256을 쓸 수 없습니다.", ex);
        }
    }

    private record Issued(RefreshToken entity, String value) {

        IssuedRefreshToken toIssued() {
            return new IssuedRefreshToken(entity.getUserId(), value);
        }
    }
}

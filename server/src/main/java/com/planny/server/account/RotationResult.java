package com.planny.server.account;

import java.util.UUID;

/** 리프레시 토큰을 새 토큰으로 바꾸려고 한 결과 */
sealed interface RotationResult {

    record Rotated(IssuedRefreshToken token) implements RotationResult {
    }

    /** 없거나 만료됐거나 로그아웃한 토큰 */
    record Rejected() implements RotationResult {
    }

    /** 이미 쓴 토큰이 다시 와서 같은 로그인의 토큰을 모두 폐기함 */
    record ReuseDetected(UUID userId) implements RotationResult {
    }
}

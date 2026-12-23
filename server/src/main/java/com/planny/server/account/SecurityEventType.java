package com.planny.server.account;

import org.slf4j.event.Level;

/** 보안 기록의 종류. code는 DB와 로그에 남는 값이다. */
enum SecurityEventType {

    SIGNED_UP("signed_up", Level.INFO),

    LOGIN_SUCCEEDED("login_succeeded", Level.INFO),

    LOGIN_FAILED("login_failed", Level.INFO),

    /** 연달아 틀려서 이 이메일의 로그인을 잠시 막음 */
    ACCOUNT_LOCKED("account_locked", Level.WARN),

    /** 한 주소에서 로그인을 너무 많이 시도함. 집계 창마다 처음 막을 때 한 번만 남긴다 */
    LOGIN_RATE_LIMITED("login_rate_limited", Level.WARN),

    /** 한 주소에서 가입을 너무 많이 시도함. 집계 창마다 처음 막을 때 한 번만 남긴다 */
    SIGNUP_RATE_LIMITED("signup_rate_limited", Level.WARN),

    /** 이미 쓴 리프레시 토큰이 다시 와서 탈취로 보고 로그인을 끊음 */
    REFRESH_TOKEN_REUSED("refresh_token_reused", Level.WARN),

    /** 비밀번호를 바꾸고 다른 기기의 로그인을 모두 끝냄 */
    PASSWORD_CHANGED("password_changed", Level.INFO),

    /** 로그인한 상태에서 비밀번호를 바꾸려다 지금 비밀번호를 틀림 */
    PASSWORD_CHANGE_FAILED("password_change_failed", Level.INFO);

    private final String code;

    private final Level level;

    SecurityEventType(String code, Level level) {
        this.code = code;
        this.level = level;
    }

    String code() {
        return code;
    }

    Level level() {
        return level;
    }
}

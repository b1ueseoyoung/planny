package com.planny.server.account;

import com.planny.server.shared.ApiException;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.password.CompromisedPasswordChecker;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

/**
 * 가입과 로그인. 비밀번호 해시는 오래 걸려서 DB 트랜잭션 밖에서 계산하고,
 * DB에는 짧게 읽고 쓰기만 한다.
 */
@Service
class AuthService {

    private final UserRepository users;

    private final PasswordEncoder passwordEncoder;

    private final CompromisedPasswordChecker leakedPasswords;

    private final TokenService tokens;

    private final LoginAttemptLimiter loginAttempts;

    private final SecurityEventRecorder securityEvents;

    /** 없는 이메일로 로그인해도 비밀번호를 확인하는 시간이 같도록 쓰는 해시 */
    private final String dummyPasswordHash;

    AuthService(UserRepository users, PasswordEncoder passwordEncoder, CompromisedPasswordChecker leakedPasswords,
            TokenService tokens, LoginAttemptLimiter loginAttempts, SecurityEventRecorder securityEvents) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.leakedPasswords = leakedPasswords;
        this.tokens = tokens;
        this.loginAttempts = loginAttempts;
        this.securityEvents = securityEvents;
        this.dummyPasswordHash = encode("planny-dummy-password");
    }

    TokenResponse signup(SignupRequest request, String clientAddress) {
        String email = normalizeEmail(request.email());
        if (users.existsByEmail(email)) {
            throw emailTaken();
        }
        requireNotLeaked("password", request.password());
        User user = new User(email, encode(request.password()), User.userNameOrDefault(request.userName()),
                User.DEFAULT_BUDGET);
        try {
            users.save(user);
        }
        catch (DataIntegrityViolationException ex) {
            // 같은 이메일로 동시에 가입한 경우
            throw emailTaken();
        }
        TokenResponse response = tokens.startSession(user.getId());
        securityEvents.record(SecurityEventType.SIGNED_UP, user.getId(), clientAddress);
        return response;
    }

    TokenResponse login(LoginRequest request, String clientAddress) {
        String email = normalizeEmail(request.email());
        // 느린 해시 계산 전에 시도를 먼저 잡아야 동시에 온 요청이 한도를 넘어 비밀번호를 시험하지 못한다
        loginAttempts.begin(email);
        boolean settled = false;
        try {
            Optional<User> user = users.findByEmail(email);
            String passwordHash = user.map(User::getPasswordHash).orElse(dummyPasswordHash);
            boolean passwordMatches = passwordEncoder.matches(request.password(), passwordHash);
            if (user.isEmpty() || !passwordMatches) {
                settled = true;
                boolean locked = loginAttempts.recordFailure(email);
                UUID userId = user.map(User::getId).orElse(null);
                securityEvents.record(SecurityEventType.LOGIN_FAILED, userId, clientAddress);
                if (locked) {
                    securityEvents.record(SecurityEventType.ACCOUNT_LOCKED, userId, clientAddress);
                }
                // 이메일이 없는지 비밀번호가 틀렸는지 구분해서 알려 주지 않는다
                throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "이메일이나 비밀번호가 맞지 않습니다.");
            }
            settled = true;
            loginAttempts.recordSuccess(email);
            TokenResponse response = tokens.startSession(user.get().getId());
            securityEvents.record(SecurityEventType.LOGIN_SUCCEEDED, user.get().getId(), clientAddress);
            return response;
        }
        finally {
            if (!settled) {
                // 서버 사정(503, DB 오류 등)으로 끝났으면 사용자가 잠기지 않게 시도를 돌려 준다
                loginAttempts.release(email);
            }
        }
    }

    TokenResponse refresh(String refreshToken, String clientAddress) {
        return tokens.refresh(refreshToken, clientAddress).orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED,
                "INVALID_REFRESH_TOKEN", "로그인이 만료됐습니다. 다시 로그인해 주세요."));
    }

    void logout(String refreshToken) {
        tokens.logout(refreshToken);
    }

    static String normalizeEmail(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    private void requireNotLeaked(String field, String rawPassword) {
        if (leakedPasswords.check(rawPassword).isCompromised()) {
            throw ApiException.invalidField(field, "다른 서비스에서 유출된 적이 있는 비밀번호입니다. 다른 비밀번호를 정해 주세요.");
        }
    }

    private String encode(String rawPassword) {
        String hash = passwordEncoder.encode(rawPassword);
        if (hash == null) {
            throw new IllegalStateException("비밀번호 해시를 만들지 못했습니다.");
        }
        return hash;
    }

    private static ApiException emailTaken() {
        return new ApiException(HttpStatus.CONFLICT, "EMAIL_TAKEN", "이미 가입된 이메일입니다.");
    }
}

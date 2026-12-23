package com.planny.server.account;

import com.planny.server.shared.ApiException;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.password.CompromisedPasswordChecker;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;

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

    private final TransactionOperations transactions;

    /** 없는 이메일로 로그인해도 비밀번호를 확인하는 시간이 같도록 쓰는 해시 */
    private final String dummyPasswordHash;

    AuthService(UserRepository users, PasswordEncoder passwordEncoder, CompromisedPasswordChecker leakedPasswords,
            TokenService tokens, LoginAttemptLimiter loginAttempts, SecurityEventRecorder securityEvents,
            TransactionOperations transactions) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.leakedPasswords = leakedPasswords;
        this.tokens = tokens;
        this.loginAttempts = loginAttempts;
        this.securityEvents = securityEvents;
        this.transactions = transactions;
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
                recordWrongPassword(SecurityEventType.LOGIN_FAILED, email, user.map(User::getId).orElse(null),
                        clientAddress);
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

    /** 지금 비밀번호를 확인하고 새 비밀번호로 바꾼다. 다른 기기의 로그인은 모두 끝내고, 이 기기에는 새 토큰을 준다. */
    TokenResponse changePassword(UUID userId, ChangePasswordRequest request, String clientAddress) {
        User user = users.findById(userId).orElseThrow(AuthService::userNotFound);
        requireCurrentPassword(user, request.currentPassword(), clientAddress);
        if (request.newPassword().equals(request.currentPassword())) {
            throw ApiException.invalidField("newPassword", "지금과 다른 비밀번호를 정해 주세요.");
        }
        requireNotLeaked("newPassword", request.newPassword());
        String newHash = encode(request.newPassword());
        // 비밀번호만 바뀌고 다른 기기의 로그인이 남는 일이 없게 함께 저장한다
        TokenResponse response = transactions.execute(status -> {
            users.findById(userId).orElseThrow(AuthService::userNotFound).changePasswordHash(newHash);
            return tokens.restartSession(userId);
        });
        securityEvents.record(SecurityEventType.PASSWORD_CHANGED, userId, clientAddress);
        return response;
    }

    /** 훔친 액세스 토큰으로 비밀번호를 맞혀 보지 못하게 로그인 실패와 같은 횟수로 센다. */
    private void requireCurrentPassword(User user, String rawPassword, String clientAddress) {
        String email = user.getEmail();
        loginAttempts.begin(email);
        boolean settled = false;
        try {
            boolean passwordMatches = passwordEncoder.matches(rawPassword, user.getPasswordHash());
            settled = true;
            if (!passwordMatches) {
                recordWrongPassword(SecurityEventType.PASSWORD_CHANGE_FAILED, email, user.getId(), clientAddress);
                // 401로 답하면 웹과 앱이 액세스 토큰이 만료된 줄 알고 토큰을 바꾸러 간다
                throw ApiException.invalidField("currentPassword", "지금 비밀번호가 맞지 않습니다.");
            }
            loginAttempts.recordSuccess(email);
        }
        finally {
            if (!settled) {
                loginAttempts.release(email);
            }
        }
    }

    private void recordWrongPassword(SecurityEventType type, String email, @Nullable UUID userId,
            String clientAddress) {
        boolean locked = loginAttempts.recordFailure(email);
        securityEvents.record(type, userId, clientAddress);
        if (locked) {
            securityEvents.record(SecurityEventType.ACCOUNT_LOCKED, userId, clientAddress);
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

    private static ApiException userNotFound() {
        return ApiException.notFound("사용자를 찾을 수 없습니다.");
    }

    private static ApiException emailTaken() {
        return new ApiException(HttpStatus.CONFLICT, "EMAIL_TAKEN", "이미 가입된 이메일입니다.");
    }
}

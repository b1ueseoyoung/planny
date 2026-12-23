package com.planny.server.account;

import com.planny.server.shared.BaseEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.annotations.UpdateTimestamp;
import org.hibernate.type.SqlTypes;
import org.jspecify.annotations.Nullable;

// 바뀐 칸만 저장한다. 모든 칸을 저장하면 이름이나 예산을 바꾸는 요청이 그 사이에 바뀐 비밀번호를 예전 값으로 되돌릴 수 있다
@DynamicUpdate
@Entity
@Table(name = "users")
class User extends BaseEntity {

    static final String DEFAULT_USER_NAME = "나";

    /** 프론트 목업 데이터와 같은 기본 예산 */
    static final long DEFAULT_BUDGET = 1_200_000;

    /** 소문자로 바꿔 저장한다 */
    private String email;

    /** Argon2id 해시 */
    private String passwordHash;

    private String userName;

    /** 한 달 생활비 예산 (원) */
    private long budget;

    /** 보조 설정 (고정 지출·달별 예산·절약 목표·제외 카테고리), jsonb */
    @JdbcTypeCode(SqlTypes.JSON)
    private UserPreferences preferences = UserPreferences.empty();

    // DB 기록용 시각. Hibernate가 저장할 때 채운다
    @CreationTimestamp
    @SuppressWarnings("UnusedVariable")
    private @Nullable Instant createdAt;

    @UpdateTimestamp
    @SuppressWarnings("UnusedVariable")
    private @Nullable Instant updatedAt;

    protected User() {
    }

    User(String email, String passwordHash, String userName, long budget) {
        this.email = email;
        this.passwordHash = passwordHash;
        this.userName = userName;
        this.budget = budget;
        this.preferences = UserPreferences.empty();
    }

    String getEmail() {
        return email;
    }

    String getPasswordHash() {
        return passwordHash;
    }

    String getUserName() {
        return userName;
    }

    long getBudget() {
        return budget;
    }

    UserPreferences getPreferences() {
        return UserPreferences.normalize(preferences);
    }

    void changePasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    void changeUserName(@Nullable String userName) {
        this.userName = userNameOrDefault(userName);
    }

    void changeBudget(long budget) {
        this.budget = budget;
    }

    void changePreferences(UserPreferences preferences) {
        this.preferences = UserPreferences.normalize(preferences);
    }

    /** 프론트 설정 화면과 같이 앞뒤 공백을 지우고, 비어 있으면 "나"로 한다. */
    static String userNameOrDefault(@Nullable String userName) {
        return (userName == null || userName.isBlank()) ? DEFAULT_USER_NAME : userName.strip();
    }
}

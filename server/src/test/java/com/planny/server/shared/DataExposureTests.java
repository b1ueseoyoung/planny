package com.planny.server.shared;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

import com.planny.server.TestcontainersConfiguration;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceException;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.orm.jpa.vendor.HibernateJpaDialect;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * DB 제약을 실제로 어겼을 때 PostgreSQL 오류 메시지의 Detail(예: Key (email)=(...) already exists)에 든
 * 사용자 값이 로그에 남지 않는지 본다.
 */
@ExtendWith(OutputCaptureExtension.class)
@Import({TestcontainersConfiguration.class, DataExposureTests.ViolationController.class})
@SpringBootTest
@AutoConfigureMockMvc
class DataExposureTests {

    @Autowired
    MockMvcTester mvc;

    @Test
    void jdbcConstraintViolationDoesNotLogValues(CapturedOutput output) {
        assertThat(mvc.get().uri("/api/v1/violations/jdbc").with(jwt())).hasStatus(HttpStatus.CONFLICT);

        assertThat(output.getAll()).contains("DB 제약 위반").contains("sqlState=23505")
                .doesNotContain(ViolationController.SECRET_EMAIL_PART);
    }

    @Test
    void hibernateConstraintViolationDoesNotLogValues(CapturedOutput output) {
        assertThat(mvc.get().uri("/api/v1/violations/hibernate").with(jwt())).hasStatus(HttpStatus.CONFLICT);

        // Hibernate의 SqlExceptionHelper도 같은 메시지를 찍는다
        assertThat(output.getAll()).contains("constraint=users_email_key")
                .doesNotContain(ViolationController.SECRET_EMAIL_PART);
    }

    @RestController
    static class ViolationController {

        static final String SECRET_EMAIL_PART = "leak-me-please";

        private static final String INSERT = """
                INSERT INTO users (id, email, password_hash, user_name, budget) VALUES (?, ?, 'x', 'x', 0)""";

        private final JdbcClient jdbc;

        private final TransactionTemplate transaction;

        private final EntityManager entityManager;

        ViolationController(JdbcClient jdbc, TransactionTemplate transaction, EntityManager entityManager) {
            this.jdbc = jdbc;
            this.transaction = transaction;
            this.entityManager = entityManager;
        }

        @GetMapping("/api/{version}/violations/jdbc")
        void jdbc() {
            String email = email();
            jdbc.sql(INSERT).param(UUID.randomUUID()).param(email).update();
            jdbc.sql(INSERT).param(UUID.randomUUID()).param(email).update();
        }

        @GetMapping("/api/{version}/violations/hibernate")
        void hibernate() {
            String email = email();
            try {
                transaction.executeWithoutResult(status -> {
                    insert(email);
                    insert(email);
                });
            }
            catch (PersistenceException ex) {
                // 리포지토리를 거치면 스프링이 해 주는 변환(제약 위반이면 DataIntegrityViolationException)을 직접 한다
                RuntimeException translated = new HibernateJpaDialect().translateExceptionIfPossible(ex);
                throw translated != null ? translated : ex;
            }
        }

        private void insert(String email) {
            entityManager.createNativeQuery(INSERT.replace("?, ?", ":id, :email"))
                    .setParameter("id", UUID.randomUUID())
                    .setParameter("email", email)
                    .executeUpdate();
        }

        private static String email() {
            return SECRET_EMAIL_PART + "-" + UUID.randomUUID() + "@example.com";
        }
    }
}

package com.planny.server;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.security.authentication.password.CompromisedPasswordChecker;
import org.springframework.security.authentication.password.CompromisedPasswordDecision;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/** 테스트는 compose.yaml과 같은 버전의 실제 PostgreSQL 컨테이너로 돌리고, 인터넷의 다른 서비스에는 요청하지 않는다. */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(DockerImageName.parse("postgres:19.0"));
    }

    @Bean
    @Primary
    CompromisedPasswordChecker testPasswordChecker() {
        return password -> new CompromisedPasswordDecision(TestAccounts.LEAKED_PASSWORD.equals(password));
    }
}

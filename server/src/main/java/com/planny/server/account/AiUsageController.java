package com.planny.server.account;

import com.planny.server.shared.ApiException;
import com.planny.server.shared.CurrentUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 계정별 AI 크레딧 조회·차감·환불 API.
 *
 * <p>조회는 로그인한 본인(웹 BFF 또는 모바일 앱)이 직접 호출할 수 있고,
 * 차감·환불은 {@code planny.auth.rate-limit.bff-secret}이 설정된 환경에서
 * Next.js BFF의 {@code X-Planny-Bff-Secret} 헤더가 일치할 때만 허용한다.
 */
@Tag(name = "AI 크레딧")
@RestController
@RequestMapping(path = "/api/{version}/me/ai-usage", version = "v1")
class AiUsageController {

    private final AiUsageService aiUsageService;
    private final byte @Nullable [] bffSecretBytes;

    AiUsageController(AiUsageService aiUsageService, AuthRateLimitProperties rateLimitProperties) {
        this.aiUsageService = aiUsageService;
        String secret = rateLimitProperties.bffSecret().strip();
        this.bffSecretBytes = secret.isEmpty() ? null : secret.getBytes(StandardCharsets.UTF_8);
    }

    @GetMapping
    AiUsageSummary getSummary(@CurrentUser UUID userId) {
        return aiUsageService.getSummary(userId);
    }

    @PostMapping("/consume")
    AiUsageConsumeResponse consume(
            @CurrentUser UUID userId,
            @Valid @RequestBody AiUsageConsumeRequest request,
            HttpServletRequest httpRequest) {
        requireBffSecretIfConfigured(httpRequest);
        return aiUsageService.consume(userId, request.feature());
    }

    @PostMapping("/refund")
    AiUsageSummary refund(
            @CurrentUser UUID userId,
            @Valid @RequestBody AiUsageRefundRequest request,
            HttpServletRequest httpRequest) {
        requireBffSecretIfConfigured(httpRequest);
        return aiUsageService.refund(userId, request.usageId());
    }

    private void requireBffSecretIfConfigured(HttpServletRequest request) {
        if (bffSecretBytes == null) {
            return;
        }
        String presented = request.getHeader(ClientAddressResolver.HEADER_BFF_SECRET);
        if (presented == null
                || !MessageDigest.isEqual(bffSecretBytes, presented.getBytes(StandardCharsets.UTF_8))) {
            throw new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "허용되지 않은 AI 사용량 변경 요청입니다.");
        }
    }
}

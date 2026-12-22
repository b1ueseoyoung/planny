package com.planny.server.account;

import com.planny.server.shared.CurrentUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "내 정보")
@RestController
@RequestMapping(path = "/api/{version}/me", version = "v1")
class MeController {

    private final MeService meService;

    MeController(MeService meService) {
        this.meService = meService;
    }

    @GetMapping
    MeResponse get(@CurrentUser UUID userId) {
        return meService.get(userId);
    }

    /** 이름이나 한 달 예산을 바꾼다. 보낸 필드만 바뀐다. */
    @PatchMapping
    MeResponse update(@CurrentUser UUID userId, @Valid @RequestBody UpdateMeRequest request) {
        return meService.update(userId, request);
    }

    /** 고정 지출·달별 맞춤 예산·월별 절약 목표·제외 카테고리를 불러온다. */
    @GetMapping("/preferences")
    UserPreferences getPreferences(@CurrentUser UUID userId) {
        return meService.getPreferences(userId);
    }

    /** 고정 지출·달별 맞춤 예산·월별 절약 목표·제외 카테고리를 통째로 저장한다. */
    @PutMapping("/preferences")
    UserPreferences updatePreferences(@CurrentUser UUID userId, @Valid @RequestBody UserPreferences request) {
        return meService.updatePreferences(userId, request);
    }

    /** 탈퇴하고 내 데이터(토큰, 보안 기록, 일정, 거래)를 모두 지운다. 되돌릴 수 없다. */
    @DeleteMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@CurrentUser UUID userId) {
        meService.delete(userId);
    }
}

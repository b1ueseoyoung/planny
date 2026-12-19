// 공용 스토어(@planny/store)에 끼우는 모바일(Expo) 플랫폼 구현.
// - 기기 데이터 저장: expo-sqlite (planny.db)
// - 인증 토큰 저장: expo-secure-store (iOS Keychain / Android Keystore)
// - 확인창: React Native Alert.alert
// - 포그라운드 복귀 감지: AppState ("active")

import type { AppPlatform } from "@planny/core/platform";
import * as Crypto from "expo-crypto";
import { Alert, AppState } from "react-native";
import { createMobileApi, normalizeApiBaseUrl } from "../api/mobile-api";
import { getMobileStorage, mobileTokenStore } from "../storage/expo-stores";

export function getConfiguredApiUrl(): string | null {
  return normalizeApiBaseUrl(process.env.EXPO_PUBLIC_API_URL);
}

function confirmAsync(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      "확인",
      message,
      [
        { text: "취소", style: "cancel", onPress: () => resolve(false) },
        { text: "계속", style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

let cachedPlatform: AppPlatform | null = null;

export function getMobilePlatform(): AppPlatform {
  if (!cachedPlatform) {
    cachedPlatform = {
      storage: getMobileStorage(),
      api: createMobileApi({
        baseUrl: getConfiguredApiUrl(),
        tokenStore: mobileTokenStore,
      }),
      confirm: confirmAsync,
      randomUUID: () => Crypto.randomUUID(),
      now: () => new Date(),
      subscribeForeground: (listener) => {
        let prevState = AppState.currentState;
        const sub = AppState.addEventListener("change", (nextState) => {
          if (prevState !== "active" && nextState === "active") {
            listener();
          }
          prevState = nextState;
        });
        return () => sub.remove();
      },
    };
  }
  return cachedPlatform;
}

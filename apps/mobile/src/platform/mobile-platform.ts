// 공용 스토어(@planny/store)에 끼우는 모바일(Expo) 플랫폼 구현.
// - 기기 데이터 저장: expo-sqlite (planny.db)
// - 인증 토큰 저장: expo-secure-store (iOS Keychain / Android Keystore)
// - 확인창: React Native Alert.alert
// - 포그라운드 복귀 감지: AppState ("active")

import type { ChatRequest } from "@planny/core/assistant/types";
import type { AppPlatform } from "@planny/core/platform";
import type { PredictRequest, PredictResponse } from "@planny/core/types";
import * as Crypto from "expo-crypto";
import { Alert, AppState } from "react-native";
import { createMobileChatClient, type MobileChatResponse } from "../api/ai-chat";
import { createMobileAiCreditsFetcher, type MobileAiCreditSummary } from "../api/ai-credits";
import {
  createMobileInsightsCoach,
  type MobileInsightsCoachRequest,
  type MobileInsightsCoachResponse,
} from "../api/ai-insights";
import { createMobileApi, normalizeApiBaseUrl } from "../api/mobile-api";
import {
  createMobileExpenseParser,
  type MobileParseExpenseRequest,
  type MobileParseExpenseResponse,
} from "../api/parse-expense";
import {
  createMobileReceiptParser,
  type MobileParseReceiptRequest,
  type MobileParseReceiptResponse,
} from "../api/parse-receipt";
import { createMobilePredictor } from "../api/predict-event";
import { createSingleFlightRefresher, type SingleFlightRefresher } from "../auth/token-refresher";
import { getMobileStorage, mobileTokenStore } from "../storage/expo-stores";

export function getConfiguredApiUrl(): string | null {
  return normalizeApiBaseUrl(process.env.EXPO_PUBLIC_API_URL);
}

export function getConfiguredAiUrl(): string | null {
  return normalizeApiBaseUrl(process.env.EXPO_PUBLIC_AI_URL);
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

let cachedRefresher: SingleFlightRefresher | null | undefined;
let cachedPlatform: AppPlatform | null = null;
let cachedPredictor: ((req: PredictRequest, authenticated: boolean) => Promise<PredictResponse>) | null = null;
let cachedExpenseParser:
  | ((req: MobileParseExpenseRequest, authenticated: boolean) => Promise<MobileParseExpenseResponse>)
  | null = null;
let cachedReceiptParser:
  | ((req: MobileParseReceiptRequest, authenticated: boolean) => Promise<MobileParseReceiptResponse>)
  | null = null;
let cachedChatClient: ((req: ChatRequest, authenticated: boolean) => Promise<MobileChatResponse>) | null = null;
let cachedInsightsCoach:
  | ((req: MobileInsightsCoachRequest, authenticated: boolean) => Promise<MobileInsightsCoachResponse>)
  | null = null;
let cachedCreditsFetcher: (() => Promise<MobileAiCreditSummary | null>) | null = null;

function getSharedRefresher(): SingleFlightRefresher | null {
  if (cachedRefresher === undefined) {
    const apiUrl = getConfiguredApiUrl();
    cachedRefresher = apiUrl
      ? createSingleFlightRefresher({ baseUrl: apiUrl, tokenStore: mobileTokenStore })
      : null;
  }
  return cachedRefresher;
}

export function getMobilePlatform(): AppPlatform {
  if (!cachedPlatform) {
    cachedPlatform = {
      storage: getMobileStorage(),
      api: createMobileApi({
        baseUrl: getConfiguredApiUrl(),
        tokenStore: mobileTokenStore,
        refresher: getSharedRefresher(),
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

/** 로그인 시 Bearer 인증 AI 예측, 비로그인·미설정 시 기기 내 규칙 기반 예측 */
export function predictMobileEvent(req: PredictRequest, authenticated: boolean): Promise<PredictResponse> {
  if (!cachedPredictor) {
    cachedPredictor = createMobilePredictor({
      aiBaseUrl: getConfiguredAiUrl(),
      tokenStore: mobileTokenStore,
      refresher: getSharedRefresher(),
    });
  }
  return cachedPredictor(req, authenticated);
}

/** 기기 규칙 파서를 먼저 실행하고, 못 찾은 경우 로그인 상태에서만 AI 보조 추출을 요청한다 */
export function parseMobileExpenseText(
  req: MobileParseExpenseRequest,
  authenticated: boolean,
): Promise<MobileParseExpenseResponse> {
  if (!cachedExpenseParser) {
    cachedExpenseParser = createMobileExpenseParser({
      aiBaseUrl: getConfiguredAiUrl(),
      tokenStore: mobileTokenStore,
      refresher: getSharedRefresher(),
    });
  }
  return cachedExpenseParser(req, authenticated);
}

/** 영수증 사진을 AI로 분석해 지출 항목을 추출한다 (로그인 계정 전용) */
export function parseMobileReceiptImage(
  req: MobileParseReceiptRequest,
  authenticated: boolean,
): Promise<MobileParseReceiptResponse> {
  if (!cachedReceiptParser) {
    cachedReceiptParser = createMobileReceiptParser({
      aiBaseUrl: getConfiguredAiUrl(),
      tokenStore: mobileTokenStore,
      refresher: getSharedRefresher(),
    });
  }
  return cachedReceiptParser(req, authenticated);
}

/** 로그인 시 AI 질문(크레딧 연동), 비로그인·미설정 시 기기 내 규칙 분석으로 답한다 */
export function askMobileAiChat(req: ChatRequest, authenticated: boolean): Promise<MobileChatResponse> {
  if (!cachedChatClient) {
    cachedChatClient = createMobileChatClient({
      aiBaseUrl: getConfiguredAiUrl(),
      tokenStore: mobileTokenStore,
      refresher: getSharedRefresher(),
    });
  }
  return cachedChatClient(req, authenticated);
}

/** 소비 분석 AI 한 줄 코칭을 요청한다 (비로그인·미설정 시 기기 규칙 요약 반환) */
export function fetchMobileInsightsCoaching(
  req: MobileInsightsCoachRequest,
  authenticated: boolean,
): Promise<MobileInsightsCoachResponse> {
  if (!cachedInsightsCoach) {
    cachedInsightsCoach = createMobileInsightsCoach({
      aiBaseUrl: getConfiguredAiUrl(),
      tokenStore: mobileTokenStore,
      refresher: getSharedRefresher(),
    });
  }
  return cachedInsightsCoach(req, authenticated);
}

/** 로그인 사용자의 이번 달 AI 크레딧 잔여량과 오늘 일정 예상 한도를 조회한다 */
export function fetchMobileAiCredits(): Promise<MobileAiCreditSummary | null> {
  if (!cachedCreditsFetcher) {
    cachedCreditsFetcher = createMobileAiCreditsFetcher({
      apiBaseUrl: getConfiguredApiUrl(),
      tokenStore: mobileTokenStore,
      refresher: getSharedRefresher(),
    });
  }
  return cachedCreditsFetcher();
}

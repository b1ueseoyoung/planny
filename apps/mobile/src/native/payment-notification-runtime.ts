// React Native 런타임에 연결된 안드로이드 결제 알림 리스너 싱글톤.
// Node 단위 테스트에서는 순수 팩토리(payment-notification-listener.ts)를 직접 사용한다.

import { NativeEventEmitter, NativeModules, Platform } from "react-native";
import {
  createPaymentNotificationBridge,
  type NativePaymentListenerSpec,
  type PaymentListenerBridge,
} from "./payment-notification-listener";

let cachedBridge: PaymentListenerBridge | null = null;

export function getPaymentNotificationBridge(): PaymentListenerBridge {
  if (!cachedBridge) {
    const rawModule = (NativeModules as Record<string, unknown>).PlannyPaymentListener as
      | NativePaymentListenerSpec
      | undefined;
    const emitter = Platform.OS === "android" && rawModule ? new NativeEventEmitter(rawModule as never) : null;

    cachedBridge = createPaymentNotificationBridge({
      platformOs: Platform.OS,
      nativeModule: rawModule ?? null,
      addEventListener: emitter
        ? (eventName, handler) =>
            emitter.addListener(eventName, (payload) => {
              if (typeof payload === "string") handler(payload);
            })
        : undefined,
    });
  }
  return cachedBridge;
}

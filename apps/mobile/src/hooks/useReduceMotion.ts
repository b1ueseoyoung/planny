// 기기의 '움직임 줄이기' 설정. 켜져 있으면 쌓이는 움직임과 저절로 바뀌는 문구를 멈춘다.
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** 아직 확인하기 전에는 null */
export function useReduceMotion(): boolean | null {
  const [reduced, setReduced] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((value) => {
        if (active) setReduced(value);
      });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}

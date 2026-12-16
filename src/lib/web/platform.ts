// 앱 데이터 스토어에 끼우는 웹 구현

import type { AppPlatform } from "@planny/core/platform";
import { webApi } from "./api";

export const webPlatform: AppPlatform = {
  // 시크릿 모드 등에서는 localStorage에 접근하는 것만으로 예외가 나서, 쓸 때마다 접근한다
  storage: {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  },
  api: webApi,
  confirm: async (message) => window.confirm(message),
  randomUUID: () => crypto.randomUUID(),
};

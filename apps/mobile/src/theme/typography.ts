// 웹(src/app/layout.tsx)과 같은 Wanted Sans 글꼴(OFL-1.1)을 iOS·Android 정적 웨이트로 로드한다.

export const FONTS = {
  regular: "WantedSans-Regular",
  medium: "WantedSans-Medium",
  semibold: "WantedSans-SemiBold",
  bold: "WantedSans-Bold",
} as const;

export type FontWeightName = keyof typeof FONTS;

/**
 * 큰 금액과 짧은 문장에만 쓰는 글꼴 (Bagel Fat One, OFL-1.1).
 * 획이 두꺼워 '담'과 '달'이 '탈'처럼 보이므로, 사용자가 적은 제목이나 본문에는 쓰지 않는다.
 */
export const DISPLAY_FONT = "BagelFatOne-Regular";

export const FONT_ASSETS = {
  [FONTS.regular]: require("../../assets/fonts/WantedSans-Regular.ttf"),
  [FONTS.medium]: require("../../assets/fonts/WantedSans-Medium.ttf"),
  [FONTS.semibold]: require("../../assets/fonts/WantedSans-SemiBold.ttf"),
  [FONTS.bold]: require("../../assets/fonts/WantedSans-Bold.ttf"),
  [DISPLAY_FONT]: require("../../assets/fonts/BagelFatOne-Regular.ttf"),
};

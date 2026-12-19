// 웹(src/app/layout.tsx)과 같은 Wanted Sans 글꼴(OFL-1.1)을 iOS·Android 정적 웨이트로 로드한다.

export const FONTS = {
  regular: "WantedSans-Regular",
  medium: "WantedSans-Medium",
  semibold: "WantedSans-SemiBold",
  bold: "WantedSans-Bold",
} as const;

export type FontWeightName = keyof typeof FONTS;

export const FONT_ASSETS = {
  [FONTS.regular]: require("../../assets/fonts/WantedSans-Regular.ttf"),
  [FONTS.medium]: require("../../assets/fonts/WantedSans-Medium.ttf"),
  [FONTS.semibold]: require("../../assets/fonts/WantedSans-SemiBold.ttf"),
  [FONTS.bold]: require("../../assets/fonts/WantedSans-Bold.ttf"),
};

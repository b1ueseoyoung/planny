// 토큰 이름은 웹의 src/app/globals.css와 똑같이 두고, 값은 앱의 '이번 달 상자' 디자인에 맞춘다.
// primary는 점선과 강조 글자, primary-fill은 화면 아래 띠와 버튼 바탕이다.
// 화면에서는 hex를 직접 쓰지 않고 colors.surface, colors["ink-2"] 같은 토큰 이름으로만 쓴다.

export type ResolvedTheme = "dark" | "light";
export type ThemePreference = "system" | ResolvedTheme;

export interface ThemeColors {
  page: string;
  surface: string;
  "surface-2": string;
  ink: string;
  "ink-2": string;
  muted: string;
  line: string;
  primary: string;
  "primary-fill": string;
  "on-primary": string;
  "primary-soft": string;
  "series-2": string;
  "series-3": string;
  ai: string;
  flame: string;
  "flame-text": string;
  "on-accent": string;
  shadow: string;
  good: string;
  warning: string;
  critical: string;
}

export const DARK_COLORS: ThemeColors = {
  page: "#17181b",
  surface: "#202226",
  "surface-2": "#2b2d32",
  ink: "#f1eee6",
  "ink-2": "#c9c6bc",
  muted: "#a9a69d",
  line: "rgba(241, 238, 230, 0.12)",
  primary: "#ffb057",
  "primary-fill": "#f1eee6",
  "on-primary": "#17181b",
  "primary-soft": "#453723",
  "series-2": "#ff8a4c",
  "series-3": "#7fcf8e",
  ai: "#7cc8f2",
  flame: "#ffb057",
  "flame-text": "#ffb057",
  "on-accent": "#17181b",
  shadow: "rgba(0, 0, 0, 0.4)",
  good: "#7fcf8e",
  warning: "#ffc65c",
  critical: "#ff8674",
};

export const LIGHT_COLORS: ThemeColors = {
  page: "#e9e8e4",
  surface: "#f6f5f2",
  "surface-2": "#dddcd6",
  ink: "#17181b",
  "ink-2": "#43454a",
  muted: "#595b60",
  line: "rgba(23, 24, 27, 0.14)",
  primary: "#8f4700",
  "primary-fill": "#17181b",
  "on-primary": "#f1eee6",
  "primary-soft": "#f5dcbb",
  "series-2": "#c2521a",
  "series-3": "#1e7a42",
  ai: "#0f5f92",
  flame: "#ff9d3c",
  "flame-text": "#8f4700",
  "on-accent": "#17181b",
  shadow: "rgba(23, 24, 27, 0.18)",
  good: "#1a6b38",
  warning: "#855200",
  critical: "#b3261e",
};

export const THEME_COLORS: Record<ResolvedTheme, ThemeColors> = {
  dark: DARK_COLORS,
  light: LIGHT_COLORS,
};

export const DEFAULT_THEME: ThemePreference = "dark";

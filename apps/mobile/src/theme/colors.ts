// src/app/globals.css의 색상 토큰과 이름·값을 그대로 맞춘다.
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
  page: "#0b0b0c",
  surface: "#171718",
  "surface-2": "#242426",
  ink: "#f2f1ee",
  "ink-2": "#c4c3bb",
  muted: "#8b8a85",
  line: "rgba(255, 255, 255, 0.08)",
  primary: "#3d8bf0",
  "primary-fill": "#2a6fd6",
  "on-primary": "#ffffff",
  "primary-soft": "#1d3a5f",
  "series-2": "#ff7a45",
  "series-3": "#2bc48a",
  ai: "#a48bff",
  flame: "#ff9a3d",
  "flame-text": "#ff9a3d",
  "on-accent": "#1a1410",
  shadow: "rgba(0, 0, 0, 0.4)",
  good: "#2fbf4a",
  warning: "#fab219",
  critical: "#ef5350",
};

export const LIGHT_COLORS: ThemeColors = {
  page: "#f4f4f1",
  surface: "#fcfcfb",
  "surface-2": "#efeee9",
  ink: "#0b0b0b",
  "ink-2": "#52514e",
  muted: "#6e6c67",
  line: "rgba(11, 11, 11, 0.1)",
  primary: "#2463c2",
  "primary-fill": "#2463c2",
  "on-primary": "#ffffff",
  "primary-soft": "#cde2fb",
  "series-2": "#d95724",
  "series-3": "#149164",
  ai: "#5b3fd6",
  flame: "#f07a1d",
  "flame-text": "#b84e00",
  "on-accent": "#1a1410",
  shadow: "rgba(11, 11, 11, 0.18)",
  good: "#0a8a0a",
  warning: "#c98600",
  critical: "#c62828",
};

export const THEME_COLORS: Record<ResolvedTheme, ThemeColors> = {
  dark: DARK_COLORS,
  light: LIGHT_COLORS,
};

export const DEFAULT_THEME: ThemePreference = "dark";

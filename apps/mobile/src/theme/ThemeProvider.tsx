import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider as NavigationThemeProvider,
  type Theme as NavigationTheme,
} from "@react-navigation/native";
import * as SystemUI from "expo-system-ui";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import {
  DEFAULT_THEME,
  THEME_COLORS,
  type ResolvedTheme,
  type ThemeColors,
  type ThemePreference,
} from "./colors";
import { FONTS } from "./typography";

interface AppThemeContextValue {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  colors: ThemeColors;
  setPreference: (next: ThemePreference) => void;
}

const AppThemeContext = createContext<AppThemeContextValue | null>(null);

function buildNavigationTheme(resolved: ResolvedTheme, colors: ThemeColors): NavigationTheme {
  const base = resolved === "dark" ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: resolved === "dark",
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.page,
      card: colors.surface,
      text: colors.ink,
      border: colors.line,
      notification: colors.critical,
    },
    fonts: {
      regular: { fontFamily: FONTS.regular, fontWeight: "400" },
      medium: { fontFamily: FONTS.medium, fontWeight: "500" },
      bold: { fontFamily: FONTS.semibold, fontWeight: "600" },
      heavy: { fontFamily: FONTS.bold, fontWeight: "700" },
    },
  };
}

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>(DEFAULT_THEME);

  const resolvedTheme: ResolvedTheme =
    preference === "system" ? (systemScheme === "light" ? "light" : "dark") : preference;

  const colors = THEME_COLORS[resolvedTheme];

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.page).catch(() => undefined);
  }, [colors.page]);

  const navigationTheme = useMemo(
    () => buildNavigationTheme(resolvedTheme, colors),
    [resolvedTheme, colors],
  );

  const value = useMemo<AppThemeContextValue>(
    () => ({ preference, resolvedTheme, colors, setPreference }),
    [preference, resolvedTheme, colors],
  );

  return (
    <AppThemeContext.Provider value={value}>
      <NavigationThemeProvider value={navigationTheme}>{children}</NavigationThemeProvider>
    </AppThemeContext.Provider>
  );
}

export function useAppTheme(): AppThemeContextValue {
  const ctx = useContext(AppThemeContext);
  if (!ctx) {
    throw new Error("useAppTheme는 AppThemeProvider 안에서만 쓸 수 있어요.");
  }
  return ctx;
}

import { AppDataStoreProvider } from "@planny/store";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { getMobilePlatform } from "@/platform/mobile-platform";
import { AppThemeProvider, useAppTheme } from "@/theme/ThemeProvider";
import { FONT_ASSETS, FONTS } from "@/theme/typography";

void SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { colors, resolvedTheme } = useAppTheme();

  return (
    <>
      <StatusBar style={resolvedTheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: FONTS.semibold, fontSize: 16 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.page },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="auth"
          options={{
            title: "로그인 · 회원가입",
            headerBackTitle: "닫기",
            presentation: "modal",
          }}
        />
        <Stack.Screen
          name="events/[id]"
          options={{
            title: "일정 상세",
            headerBackTitle: "캘린더",
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);
  const platform = useMemo(() => getMobilePlatform(), []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <AppDataStoreProvider platform={platform}>
          <RootNavigator />
        </AppDataStoreProvider>
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}

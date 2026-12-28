import { AppDataStoreProvider } from "@planny/store";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PaymentInboxSyncBridge } from "@/hooks/usePaymentInbox";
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
          headerStyle: { backgroundColor: colors.page },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontFamily: FONTS.bold, fontSize: 17 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.page },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* 제목은 화면 안에 크게 있어서 위쪽 띠에는 비워 둔다 */}
        <Stack.Screen
          name="auth"
          options={{
            title: "",
            headerBackTitle: "닫기",
            presentation: "modal",
          }}
        />
        <Stack.Screen
          name="password"
          options={{
            title: "",
            headerBackTitle: "닫기",
            presentation: "modal",
          }}
        />
        <Stack.Screen
          name="events/[id]"
          options={{
            title: "",
            headerBackTitle: "뒤로",
          }}
        />
        <Stack.Screen
          name="chat"
          options={{
            title: "",
            headerBackTitle: "뒤로",
          }}
        />
        <Stack.Screen
          name="insights"
          options={{
            title: "",
            headerBackTitle: "뒤로",
          }}
        />
        <Stack.Screen
          name="payment-inbox"
          options={{
            title: "",
            headerBackTitle: "뒤로",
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
          <PaymentInboxSyncBridge />
          <RootNavigator />
        </AppDataStoreProvider>
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}

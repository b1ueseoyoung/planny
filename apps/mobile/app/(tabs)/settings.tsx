import { useAppData } from "@planny/store";
import { Link } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";
import type { ThemePreference } from "@/theme/colors";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "dark", label: "다크" },
  { value: "light", label: "라이트" },
  { value: "system", label: "시스템" },
];

export default function SettingsScreen() {
  const { auth } = useAppData();
  const { preference, resolvedTheme, colors, setPreference } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [busyAction, setBusyAction] = useState<"logout" | "delete" | "retry" | null>(null);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);

  const handleLogout = async () => {
    setBusyAction("logout");
    setAccountMessage(null);
    const result = await auth.logout();
    setBusyAction(null);
    if (!result.ok && result.error) {
      setAccountMessage(result.error);
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      "계정 탈퇴",
      "서버의 계정·일정·지출 기록이 모두 지워지고 되돌릴 수 없어요.\n이 기기의 기록은 그대로 남아요. 정말 탈퇴할까요?",
      [
        { text: "취소", style: "cancel" },
        {
          text: "탈퇴",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyAction("delete");
              setAccountMessage(null);
              const result = await auth.deleteAccount();
              setBusyAction(null);
              if (!result.ok && result.error) {
                setAccountMessage(result.error);
              }
            })();
          },
        },
      ],
    );
  };

  const handleRetrySync = async () => {
    setBusyAction("retry");
    setAccountMessage(null);
    const result = await auth.retrySync();
    setBusyAction(null);
    if (!result.ok && result.error) {
      setAccountMessage(result.error);
    }
  };

  const swatches: { name: string; color: string }[] = [
    { name: "primary", color: colors.primary },
    { name: "series-2", color: colors["series-2"] },
    { name: "series-3", color: colors["series-3"] },
    { name: "ai", color: colors.ai },
    { name: "good", color: colors.good },
    { name: "warning", color: colors.warning },
    { name: "critical", color: colors.critical },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.page }]}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
    >
      <AppText weight="bold" size={24}>
        설정
      </AppText>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          계정 및 동기화
        </AppText>

        {auth.loading ? (
          <AppText size={13} tone="muted">
            로그인 상태를 확인하는 중이에요...
          </AppText>
        ) : auth.authenticated ? (
          <>
            <View style={styles.accountInfo}>
              <AppText weight="semibold" size={15}>
                {auth.user?.userName ?? "Planny 사용자"}
              </AppText>
              <AppText size={13} tone="muted">
                {auth.user?.email ?? "로그인됨"}
              </AppText>
            </View>

            {(auth.pendingSyncCount > 0 || auth.syncError) && (
              <View style={[styles.syncBanner, { backgroundColor: colors["surface-2"] }]}>
                <AppText size={13} tone={auth.syncError ? "warning" : "ink-2"}>
                  {auth.syncError ?? `서버에 보낼 변경 ${auth.pendingSyncCount}건이 대기 중이에요.`}
                </AppText>
                <Pressable
                  disabled={busyAction !== null}
                  onPress={() => void handleRetrySync()}
                  style={[styles.smallButton, { backgroundColor: colors["primary-fill"] }]}
                >
                  <AppText weight="semibold" size={12} tone="on-primary">
                    {busyAction === "retry" ? "동기화 중..." : "지금 다시 보내기"}
                  </AppText>
                </Pressable>
              </View>
            )}

            <View style={styles.actionRow}>
              <Pressable
                disabled={busyAction !== null}
                onPress={() => void handleLogout()}
                style={[styles.secondaryButton, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
              >
                <AppText weight="semibold" size={14}>
                  {busyAction === "logout" ? "로그아웃 중..." : "로그아웃"}
                </AppText>
              </Pressable>
              <Pressable
                disabled={busyAction !== null}
                onPress={handleDeleteAccount}
                style={[styles.secondaryButton, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
              >
                <AppText weight="semibold" size={14} tone="critical">
                  {busyAction === "delete" ? "처리 중..." : "계정 탈퇴"}
                </AppText>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <AppText size={13} tone="ink-2" style={styles.body}>
              {auth.serverConfigured
                ? "로그인하면 여러 기기에서 일정과 지출을 동기화할 수 있어요. 로그인하지 않아도 이 기기(SQLite)에 저장돼요."
                : "지금은 기기 전용 모드예요. 모든 기록이 이 기기(SQLite)에 저장돼요. EXPO_PUBLIC_API_URL을 설정하면 로그인과 서버 동기화가 켜져요."}
            </AppText>
            <Link href="/auth" asChild>
              <Pressable style={[styles.primaryButton, { backgroundColor: colors["primary-fill"] }]}>
                <AppText weight="semibold" size={14} tone="on-primary">
                  로그인 · 회원가입
                </AppText>
              </Pressable>
            </Link>
          </>
        )}

        {accountMessage && (
          <AppText size={13} tone="critical">
            {accountMessage}
          </AppText>
        )}
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          화면 테마
        </AppText>
        <AppText size={13} tone="muted">
          현재 적용된 테마: {resolvedTheme === "dark" ? "다크" : "라이트"}
        </AppText>
        <View style={[styles.segment, { backgroundColor: colors["surface-2"] }]}>
          {THEME_OPTIONS.map((option) => {
            const active = preference === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setPreference(option.value)}
                style={[styles.segmentItem, active && { backgroundColor: colors["primary-fill"] }]}
              >
                <AppText
                  weight={active ? "semibold" : "medium"}
                  size={14}
                  tone={active ? "on-primary" : "ink-2"}
                >
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          색상 토큰 · 글꼴 확인
        </AppText>
        <View style={styles.swatchRow}>
          {swatches.map((swatch) => (
            <View key={swatch.name} style={styles.swatchItem}>
              <View style={[styles.swatchDot, { backgroundColor: swatch.color }]} />
              <AppText size={11} tone="muted">
                {swatch.name}
              </AppText>
            </View>
          ))}
        </View>
        <View style={styles.fontSample}>
          <AppText weight="regular" size={14} tone="ink-2">
            Wanted Sans Regular · 이번 달 생활비 1,200,000원
          </AppText>
          <AppText weight="medium" size={14} tone="ink-2">
            Wanted Sans Medium · 이번 달 생활비 1,200,000원
          </AppText>
          <AppText weight="semibold" size={14}>
            Wanted Sans SemiBold · 이번 달 생활비 1,200,000원
          </AppText>
          <AppText weight="bold" size={14}>
            Wanted Sans Bold · 이번 달 생활비 1,200,000원
          </AppText>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 16,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  accountInfo: {
    gap: 2,
  },
  syncBanner: {
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  smallButton: {
    alignSelf: "flex-start",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  actionRow: {
    flexDirection: "row",
    gap: 10,
  },
  primaryButton: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
  secondaryButton: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
    alignItems: "center",
  },
  body: {
    lineHeight: 20,
  },
  segment: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    borderRadius: 9,
    paddingVertical: 10,
    alignItems: "center",
  },
  swatchRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  swatchItem: {
    alignItems: "center",
    gap: 4,
    minWidth: 52,
  },
  swatchDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  fontSample: {
    gap: 6,
    marginTop: 4,
  },
});

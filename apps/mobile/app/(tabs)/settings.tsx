import { dailyBaselineTotal, hasDailyBaseline } from "@planny/core/daily-baseline";
import { formatWon } from "@planny/core/format";
import { useAppData } from "@planny/store";
import { Link, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MobileAiCreditSummary } from "@/api/ai-credits";
import { AppText } from "@/components/AppText";
import { FormScreen } from "@/components/FormScreen";
import { fetchMobileAiCredits } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";
import type { ThemePreference } from "@/theme/colors";
import { FONTS } from "@/theme/typography";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "dark", label: "다크" },
  { value: "light", label: "라이트" },
  { value: "system", label: "시스템" },
];

const BUDGET_PRESETS = [800_000, 1_200_000, 1_500_000, 2_000_000] as const;

export default function SettingsScreen() {
  const {
    data,
    dailyBaseline,
    auth,
    setUserName,
    setBudget,
    reopenOnboarding,
    resetToMock,
    startFresh,
  } = useAppData();
  const { preference, resolvedTheme, colors, setPreference } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [busyAction, setBusyAction] = useState<"logout" | "delete" | "retry" | null>(null);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);
  const [aiCredits, setAiCredits] = useState<MobileAiCreditSummary | null>(null);

  useEffect(() => {
    if (!auth.authenticated) return;
    let active = true;
    void fetchMobileAiCredits().then((summary) => {
      if (active && summary) setAiCredits(summary);
    });
    return () => {
      active = false;
    };
  }, [auth.authenticated]);

  const nameInput = nameDraft ?? data.userName;
  const budgetInput = budgetDraft ?? String(data.budget);
  const setNameInput = (next: string) => setNameDraft(next);
  const setBudgetInput = (next: string) => setBudgetDraft(next);

  const parsedBudget = Math.max(0, Math.round(Number(budgetInput.replace(/[^0-9]/g, "")) || 0));

  const handleSaveProfile = () => {
    const cleanName = nameInput.trim().slice(0, 20) || "나";
    if (cleanName !== data.userName) {
      setUserName(cleanName);
    }
    if (parsedBudget !== data.budget) {
      setBudget(parsedBudget);
    }
    setNameDraft(null);
    setBudgetDraft(null);
    setProfileSaved(true);
  };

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

  const handleResetToMock = () => {
    Alert.alert("샘플 데이터로 채우기", "지금 기록을 샘플 데이터로 바꿀까요?", [
      { text: "취소", style: "cancel" },
      { text: "바꾸기", onPress: () => resetToMock() },
    ]);
  };

  const handleStartFresh = () => {
    Alert.alert("빈 상태로 새로 시작", "현재 일정과 지출 기록을 모두 비울까요?", [
      { text: "취소", style: "cancel" },
      { text: "비우기", style: "destructive", onPress: () => startFresh() },
    ]);
  };

  return (
    <FormScreen contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}>
      <AppText weight="bold" size={24}>
        설정
      </AppText>

      {/* 프로필 및 한 달 예산 */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          프로필 · 한 달 예산
        </AppText>

        <View style={styles.field}>
          <AppText weight="medium" size={13} tone="ink-2">
            이름
          </AppText>
          <TextInput
            value={nameInput}
            onChangeText={(v) => {
              setProfileSaved(false);
              setNameInput(v);
            }}
            maxLength={20}
            placeholder="나"
            placeholderTextColor={colors.muted}
            style={[
              styles.input,
              { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
            ]}
          />
        </View>

        <View style={styles.field}>
          <AppText weight="medium" size={13} tone="ink-2">
            한 달 생활비 예산 ({formatWon(parsedBudget)})
          </AppText>
          <TextInput
            value={budgetInput}
            onChangeText={(v) => {
              setProfileSaved(false);
              setBudgetInput(v.replace(/[^0-9]/g, ""));
            }}
            keyboardType="number-pad"
            placeholder="1200000"
            placeholderTextColor={colors.muted}
            style={[
              styles.input,
              { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
            ]}
          />
          <View style={styles.presetRow}>
            {BUDGET_PRESETS.map((amount) => (
              <Pressable
                key={amount}
                onPress={() => {
                  setProfileSaved(false);
                  setBudgetInput(String(amount));
                }}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor:
                      parsedBudget === amount ? colors["primary-soft"] : colors["surface-2"],
                  },
                ]}
              >
                <AppText
                  weight="medium"
                  size={12}
                  tone={parsedBudget === amount ? "primary" : "ink-2"}
                >
                  {amount / 10_000}만원
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>

        {profileSaved && (
          <AppText size={13} tone="good">
            이름과 예산을 저장했어요.
          </AppText>
        )}

        <Pressable
          onPress={handleSaveProfile}
          style={[styles.primaryButton, { backgroundColor: colors["primary-fill"] }]}
        >
          <AppText weight="semibold" size={14} tone="on-primary">
            이름 · 예산 저장
          </AppText>
        </Pressable>
      </View>

      {/* 화면 테마 */}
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

      {/* 계정 및 동기화 */}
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
                {auth.user?.userName ?? data.userName}
              </AppText>
              <AppText size={13} tone="muted">
                {auth.user?.email ?? "로그인됨"}
              </AppText>
            </View>

            {aiCredits && (
              <View style={[styles.syncBanner, { backgroundColor: colors["surface-2"] }]}>
                <View style={styles.creditRow}>
                  <AppText weight="medium" size={13} tone="ink-2">
                    이번 달 AI 크레딧
                  </AppText>
                  <AppText weight="bold" size={13} tone="primary">
                    {aiCredits.monthlyRemaining} / {aiCredits.monthlyLimit}
                  </AppText>
                </View>
                <AppText size={12} tone="muted">
                  오늘 일정 예상 AI {aiCredits.dailyPredictRemaining}/{aiCredits.dailyPredictLimit} ·{" "}
                  {aiCredits.resetDate} 초기화
                </AppText>
              </View>
            )}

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
                ? "로그인하면 여러 기기 동기화와 AI 예측을 쓸 수 있어요. 로그인하지 않아도 이 기기(SQLite)에 저장돼요."
                : "지금은 기기 전용 모드예요. 모든 기록이 이 기기(SQLite)에 저장돼요. EXPO_PUBLIC_API_URL을 설정하면 로그인과 서버 동기화가 켜져요."}
            </AppText>
            <Link href="/auth" asChild>
              <Pressable
                style={StyleSheet.flatten([styles.primaryButton, { backgroundColor: colors["primary-fill"] }])}
              >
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

      {/* 데이터 및 생활비 기준 */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          데이터 관리
        </AppText>
        <AppText size={13} tone="muted">
          {hasDailyBaseline(dailyBaseline)
            ? `하루 생활비 기준: 약 ${formatWon(dailyBaselineTotal(dailyBaseline))}/일 (기존 기록을 지우지 않고 바꿀 수 있어요)`
            : "하루 생활비 기준이 아직 없어요. 설정하면 첫 주 예측이 안정돼요."}
        </AppText>
        <View style={styles.dataButtons}>
          <Pressable
            onPress={() => {
              reopenOnboarding();
              router.replace("/(tabs)");
            }}
            style={[styles.outlineButton, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
          >
            <AppText weight="medium" size={14}>
              예산 · 생활비 기준 다시 설정
            </AppText>
          </Pressable>
          <View style={styles.actionRow}>
            <Pressable
              onPress={handleResetToMock}
              style={[styles.secondaryButton, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
            >
              <AppText weight="medium" size={13} tone="ink-2">
                샘플 데이터
              </AppText>
            </Pressable>
            <Pressable
              onPress={handleStartFresh}
              style={[styles.secondaryButton, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
            >
              <AppText weight="medium" size={13} tone="critical">
                기록 비우기
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>
      {/* 앱 정보 및 개인정보 처리방침 */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          앱 정보
        </AppText>
        <AppText size={13} tone="muted">
          Planny v0.1.0 · 개인정보 수집·이용 및 계정 삭제 안내를 언제든 확인할 수 있어요.
        </AppText>
        <Pressable
          onPress={() => {
            const base = (process.env.EXPO_PUBLIC_AI_URL ?? "").trim().replace(/\/+$/, "");
            if (!base) {
              Alert.alert(
                "개인정보 처리방침",
                "웹 주소(EXPO_PUBLIC_AI_URL)가 설정되면 /privacy 페이지로 바로 이동할 수 있어요.",
              );
              return;
            }
            void Linking.openURL(`${base}/privacy`).catch(() => {
              Alert.alert("열기 실패", "브라우저에서 개인정보 처리방침 페이지를 열지 못했어요.");
            });
          }}
          style={[styles.outlineButton, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
        >
          <AppText weight="medium" size={14}>
            개인정보 처리방침 보기
          </AppText>
        </Pressable>
      </View>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 18,
    paddingBottom: 36,
    gap: 14,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  field: {
    gap: 6,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: FONTS.regular,
    fontSize: 15,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 2,
  },
  presetChip: {
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  accountInfo: {
    gap: 2,
  },
  syncBanner: {
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  creditRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
  outlineButton: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
    alignItems: "center",
  },
  dataButtons: {
    gap: 8,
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
});

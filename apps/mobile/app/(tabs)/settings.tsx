// 설정: 한 달 예산과 이름, 화면 밝기, 계정, 기록 관리.
import { Ionicons } from "@expo/vector-icons";
import { dailyBaselineTotal, hasDailyBaseline } from "@planny/core/daily-baseline";
import { formatDateKo, isSupportedDate } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { PAYMENT_APP_ALLOWLIST } from "@planny/core/payment-inbox";
import { useAppData } from "@planny/store";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MobileAiCreditSummary } from "@/api/ai-credits";
import { AmountInput } from "@/components/AmountInput";
import { AppText } from "@/components/AppText";
import { FormScreen } from "@/components/FormScreen";
import { Chip, Field, Input, WideButton } from "@/components/form";
import { usePaymentInbox } from "@/hooks/usePaymentInbox";
import { getPaymentNotificationBridge } from "@/native/payment-notification-runtime";
import { fetchMobileAiCredits } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";
import type { ThemePreference } from "@/theme/colors";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "dark", label: "어둡게" },
  { value: "light", label: "밝게" },
  { value: "system", label: "휴대폰 설정대로" },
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
  const { preference, colors, setPreference } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const focused = useIsFocused();

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [busyAction, setBusyAction] = useState<"logout" | "delete" | "retry" | null>(null);
  const [accountMessage, setAccountMessage] = useState<string | null>(null);

  const [aiCredits, setAiCredits] = useState<MobileAiCreditSummary | null>(null);
  const { settings: paymentSettings, items: pendingPayments, store: paymentStore } = usePaymentInbox();
  const [notifPermissionGranted, setNotifPermissionGranted] = useState(false);
  const paymentBridge = getPaymentNotificationBridge();
  const nativeListenerAvailable = paymentBridge.isAvailable();

  // 다른 탭에서 AI를 쓰고 돌아오면 남은 개수가 바뀌므로, 설정을 열 때마다 다시 불러온다
  useEffect(() => {
    if (!auth.authenticated || !focused) return;
    let active = true;
    void fetchMobileAiCredits().then((summary) => {
      if (active && summary) setAiCredits(summary);
    });
    return () => {
      active = false;
    };
  }, [auth.authenticated, focused]);

  useEffect(() => {
    if (!focused || !nativeListenerAvailable) return;
    let active = true;
    void paymentBridge.isPermissionGranted().then((granted) => {
      if (active) setNotifPermissionGranted(granted);
    });
    return () => {
      active = false;
    };
  }, [focused, nativeListenerAvailable, paymentBridge]);

  // 저장했다는 안내는 잠깐만 보여 준다. 계속 두면 로그아웃한 뒤에도 남는다
  useEffect(() => {
    if (!profileSaved) return;
    const timer = setTimeout(() => setProfileSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [profileSaved]);

  const nameInput = nameDraft ?? data.userName;
  const budgetInput = budgetDraft ?? String(data.budget);
  const budget = Number(budgetInput) || 0;
  const cleanName = nameInput.trim().slice(0, 20) || "나";
  const changed = cleanName !== data.userName || budget !== data.budget;

  const handleSaveProfile = () => {
    if (cleanName !== data.userName) setUserName(cleanName);
    if (budget !== data.budget) setBudget(budget);
    setNameDraft(null);
    setBudgetDraft(null);
    setProfileSaved(true);
  };

  const editBudget = (digits: string) => {
    setProfileSaved(false);
    setBudgetDraft(digits);
  };

  const handleLogout = async () => {
    setBusyAction("logout");
    setAccountMessage(null);
    const result = await auth.logout();
    setBusyAction(null);
    if (!result.ok) {
      if (result.error) setAccountMessage(result.error);
      return;
    }
    // 다음에 로그인하는 계정에 앞 계정의 값이 섞이지 않게 비운다
    setNameDraft(null);
    setBudgetDraft(null);
    setAiCredits(null);
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      "계정 탈퇴",
      "계정에 저장된 지출과 일정이 모두 지워지고 되돌릴 수 없어요.\n이 휴대폰의 기록은 그대로 남아요. 정말 탈퇴할까요?",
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
    // 실패한 이유는 바로 위 안내(auth.syncError)에 이미 나온다
    await auth.retrySync();
    setBusyAction(null);
  };

  const handleResetToMock = () => {
    Alert.alert(
      "샘플로 채우기",
      auth.authenticated
        ? "지금 기록을 지우고 샘플로 바꿀까요? 계정에 저장된 기록도 함께 바뀌어요."
        : "지금 기록을 지우고 샘플로 바꿀까요?",
      [
        { text: "취소", style: "cancel" },
        { text: "바꾸기", style: "destructive", onPress: () => resetToMock() },
      ],
    );
  };

  const handleStartFresh = () => {
    Alert.alert(
      "기록 모두 지우기",
      auth.authenticated
        ? "지출과 일정을 모두 지울까요? 계정에 저장된 기록도 함께 지워지고 되돌릴 수 없어요."
        : "지출과 일정을 모두 지울까요? 되돌릴 수 없어요.",
      [
        { text: "취소", style: "cancel" },
        { text: "지우기", style: "destructive", onPress: () => startFresh() },
      ],
    );
  };

  const openPrivacy = () => {
    const base = (process.env.EXPO_PUBLIC_AI_URL ?? "").trim().replace(/\/+$/, "");
    if (!base) {
      Alert.alert(
        "개인정보 처리방침",
        __DEV__
          ? "EXPO_PUBLIC_AI_URL에 웹 주소를 넣으면 /privacy 페이지를 열어요."
          : "지금은 페이지를 열 수 없어요.",
      );
      return;
    }
    void Linking.openURL(`${base}/privacy`).catch(() => {
      Alert.alert("열지 못했어요", "브라우저에서 개인정보 처리방침을 열지 못했어요.");
    });
  };

  return (
    <FormScreen style={{ marginTop: insets.top }} contentContainerStyle={styles.content}>
      <AppText weight="bold" size={28} style={styles.title}>
        설정
      </AppText>

      <View style={styles.fields}>
        <Field label="한 달 예산">
          <AmountInput value={budgetInput} onChangeValue={editBudget} accessibilityLabel="한 달 예산" />
          <View style={styles.chips}>
            {BUDGET_PRESETS.map((amount) => (
              <Chip
                key={amount}
                label={`${amount / 10_000}만원`}
                active={budget === amount}
                onPress={() => editBudget(String(amount))}
              />
            ))}
          </View>
        </Field>
        <Field label="이름">
          <Input
            value={nameInput}
            onChangeText={(text) => {
              setProfileSaved(false);
              setNameDraft(text);
            }}
            maxLength={20}
            placeholder="나"
            accessibilityLabel="이름"
          />
        </Field>
        {changed ? (
          <WideButton label="바꾼 내용 저장" disabled={budget <= 0} onPress={handleSaveProfile} />
        ) : (
          profileSaved && (
            <AppText weight="medium" size={15} tone="good" accessibilityLiveRegion="polite">
              바꾼 내용을 저장했어요
            </AppText>
          )
        )}
      </View>

      <Section title="화면 밝기">
        <View style={styles.chips}>
          {THEME_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              active={preference === option.value}
              onPress={() => setPreference(option.value)}
            />
          ))}
        </View>
      </Section>

      <Section title="계정">
        {auth.loading ? (
          <AppText size={15} tone="muted">
            로그인했는지 확인하고 있어요
          </AppText>
        ) : auth.authenticated ? (
          <>
            <View>
              <AppText weight="medium" size={16}>
                {auth.user?.userName ?? data.userName}
              </AppText>
              <AppText size={15} tone="muted">
                {auth.user?.email ?? "로그인했어요"}
              </AppText>
            </View>

            {aiCredits && (
              <View>
                <AppText weight="medium" size={16}>
                  이번 달 AI 크레딧 {aiCredits.monthlyLimit}개 중에 {aiCredits.monthlyRemaining}개 남았어요
                </AppText>
                <AppText size={14} tone="muted" style={styles.detail}>
                  {creditDetail(aiCredits)}
                </AppText>
              </View>
            )}

            {(auth.pendingSyncCount > 0 || auth.syncError) && (
              <View style={[styles.notice, { backgroundColor: colors["surface-2"] }]}>
                <View accessibilityLiveRegion="polite">
                  {auth.pendingSyncCount > 0 && (
                    <AppText weight="medium" size={15} style={styles.body}>
                      아직 계정에 저장하지 못한 내용이 {auth.pendingSyncCount}개 있어요
                    </AppText>
                  )}
                  {auth.syncError && (
                    <AppText size={15} tone="warning" style={styles.body}>
                      {auth.syncError}
                    </AppText>
                  )}
                </View>
                <WideButton
                  label={busyAction === "retry" ? "저장하고 있어요" : "지금 다시 저장"}
                  disabled={busyAction !== null}
                  onPress={() => void handleRetrySync()}
                />
              </View>
            )}

            <Row
              title="비밀번호 바꾸기"
              detail="바꾸면 다른 기기에서는 로그아웃돼요"
              disabled={busyAction !== null}
              onPress={() => router.push("/password")}
            />
            <Row
              title={busyAction === "logout" ? "로그아웃하고 있어요" : "로그아웃"}
              detail="이 휴대폰의 기록은 지워지고 계정에는 남아요"
              disabled={busyAction !== null}
              onPress={() => void handleLogout()}
            />
            <Row
              title={busyAction === "delete" ? "탈퇴하고 있어요" : "계정 탈퇴"}
              detail="계정에 저장된 기록이 모두 지워져요"
              critical
              disabled={busyAction !== null}
              onPress={handleDeleteAccount}
            />
          </>
        ) : (
          <>
            <AppText size={15} tone="ink-2" style={styles.body}>
              {auth.serverConfigured
                ? "지금은 이 휴대폰에만 저장돼요. 로그인하면 다른 휴대폰에서도 같은 상자를 볼 수 있고, AI가 일정에 들 돈을 예상해요."
                : "기록은 이 휴대폰에만 저장돼요."}
            </AppText>
            {__DEV__ && !auth.serverConfigured && (
              <AppText size={14} tone="muted">
                개발 중에만 보여요: EXPO_PUBLIC_API_URL에 서버 주소를 넣으면 로그인할 수 있어요
              </AppText>
            )}
            {auth.serverConfigured && <WideButton label="로그인" onPress={() => router.push("/auth")} />}
          </>
        )}

        {accountMessage && (
          <AppText weight="medium" size={15} tone="critical" accessibilityLiveRegion="polite">
            {accountMessage}
          </AppText>
        )}
      </Section>

      <Section title="결제 알림 자동 기록">
        <View style={styles.chips}>
          <Chip
            label="자동 기록 끄기"
            active={!paymentSettings.enabled}
            onPress={() => paymentStore.setEnabled(false)}
          />
          <Chip
            label="자동 기록 켜기"
            active={paymentSettings.enabled}
            onPress={() => paymentStore.setEnabled(true)}
          />
        </View>

        <AppText size={14} tone="ink-2" style={styles.body}>
          {nativeListenerAvailable
            ? "고른 카드·페이 앱 알림만 기기 안에서 읽어 대기함에 모아요. 문자(SMS) 앱은 읽지 않고, 확인한 결제만 상자에 들어가요."
            : Platform.OS === "ios"
              ? "iOS는 시스템 정책상 백그라운드 알림 자동 읽기가 어려워요. 대신 '지출 적기'의 문자 붙여넣기·영수증 촬영을 바로 쓸 수 있고, 아래 대기함에서 체험해 볼 수 있어요."
              : "실제 백그라운드 알림 자동 읽기는 Android APK 빌드에서 동작해요. Expo Go에서도 아래 대기함에서 승인·중복·취소 흐름을 체험할 수 있어요."}
        </AppText>

        {nativeListenerAvailable && paymentSettings.enabled && !notifPermissionGranted && (
          <View style={[styles.notice, { backgroundColor: colors["surface-2"] }]}>
            <AppText size={14} tone="ink-2" style={styles.body}>
              안드로이드 설정에서 Planny의 알림 접근 권한을 켜야 카드·페이 결제 알림을 받을 수 있어요.
            </AppText>
            <WideButton
              label="알림 접근 권한 설정 열기"
              onPress={() => {
                void paymentBridge.openSettings();
              }}
            />
          </View>
        )}

        {nativeListenerAvailable && paymentSettings.enabled && notifPermissionGranted && (
          <AppText weight="medium" size={14} tone="good">
            알림 접근 권한이 켜져 있어요 · 선택한 앱 {paymentSettings.enabledAppIds.length}개 감시 중
          </AppText>
        )}

        {paymentSettings.enabled && (
          <View style={styles.appPickerBlock}>
            <AppText weight="medium" size={14} tone="muted">
              읽을 카드·페이 앱 (문자 앱 제외)
            </AppText>
            <View style={styles.chips}>
              {PAYMENT_APP_ALLOWLIST.map((app) => (
                <Chip
                  key={app.id}
                  label={app.label}
                  active={paymentSettings.enabledAppIds.includes(app.id)}
                  onPress={() => paymentStore.toggleApp(app.id)}
                />
              ))}
            </View>
          </View>
        )}

        <Row
          title={pendingPayments.length > 0 ? `확인할 결제 대기함 (${pendingPayments.length}건)` : "확인할 결제 대기함"}
          detail={
            pendingPayments.length > 0
              ? "감지된 결제를 확인하고 상자에 담거나 고칠 수 있어요"
              : "감지된 카드·페이 결제가 여기에 모여요"
          }
          onPress={() => router.push("/payment-inbox")}
        />
      </Section>

      <Section title="기록">
        <Row
          title="예산과 하루 생활비 다시 정하기"
          detail={
            hasDailyBaseline(dailyBaseline)
              ? `지금은 하루 ${formatWon(dailyBaselineTotal(dailyBaseline))} 기준이에요. 적은 기록은 그대로 있어요`
              : "하루 생활비를 고르면 기록이 적어도 예상이 덜 흔들려요"
          }
          onPress={() => {
            reopenOnboarding();
            router.replace("/(tabs)");
          }}
        />
        <Row title="샘플로 채우기" detail="지금 기록을 지우고 둘러보기용 기록을 넣어요" onPress={handleResetToMock} />
        <Row
          title="기록 모두 지우기"
          detail={`지출 ${data.transactions.length}개와 일정 ${data.events.length}개를 지워요`}
          critical
          onPress={handleStartFresh}
        />
      </Section>

      <Section title="앱 정보">
        <Row title="개인정보 처리방침" detail="무엇을 저장하고 어떻게 지우는지 볼 수 있어요" onPress={openPrivacy} />
        <AppText size={14} tone="muted">
          Planny v0.1.0
        </AppText>
      </Section>
    </FormScreen>
  );
}

function creditDetail({ dailyPredictRemaining, resetDate }: MobileAiCreditSummary): string {
  const today = `오늘 일정 예상은 ${dailyPredictRemaining}번 더 할 수 있어요`;
  return isSupportedDate(resetDate) ? `${today}. ${formatDateKo(resetDate, false)}에 다시 채워져요` : today;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <AppText weight="bold" size={18}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

function Row({
  title,
  detail,
  critical = false,
  disabled = false,
  onPress,
}: {
  title: string;
  detail: string;
  critical?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [styles.row, (pressed || disabled) && styles.dimmed]}
    >
      <View style={styles.rowText}>
        <AppText weight="medium" size={16} tone={critical ? "critical" : "ink"}>
          {title}
        </AppText>
        <AppText size={14} tone="muted" style={styles.detail}>
          {detail}
        </AppText>
      </View>
      <Ionicons name="chevron-forward" size={17} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 22, paddingTop: 14, paddingBottom: 36, gap: 34 },
  title: { lineHeight: 36, marginBottom: -18 },
  fields: { gap: 16 },
  section: { gap: 14 },
  appPickerBlock: { gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  notice: { borderRadius: 10, padding: 16, gap: 12 },
  body: { lineHeight: 22 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  rowText: { flex: 1, gap: 1 },
  detail: { lineHeight: 20 },
  dimmed: { opacity: 0.6 },
});

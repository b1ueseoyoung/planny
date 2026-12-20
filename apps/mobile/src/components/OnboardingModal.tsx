// 첫 방문 또는 로그아웃 후 처음 안내(온보딩) 모달.
// 내 예산으로 시작하기, 샘플 데이터로 둘러보기, 기존 계정 로그인 중 하나를 고를 수 있다.

import { formatWon } from "@planny/core/format";
import { useAppData } from "@planny/store";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";
import { FONTS } from "@/theme/typography";

const BUDGET_PRESETS = [800_000, 1_200_000, 1_500_000, 2_000_000] as const;

export interface OnboardingModalProps {
  visible: boolean;
  onPressLogin: () => void;
}

export function OnboardingModal({ visible, onPressLogin }: OnboardingModalProps) {
  const { auth, completeOnboarding } = useAppData();
  const { colors } = useAppTheme();
  const [step, setStep] = useState<"choice" | "fresh">("choice");
  const [userName, setUserName] = useState("");
  const [budgetText, setBudgetText] = useState("1200000");

  const parsedBudget = Math.max(0, Math.round(Number(budgetText.replace(/[^0-9]/g, "")) || 0));

  const handleStartFresh = () => {
    completeOnboarding({
      mode: "fresh",
      userName: userName.trim() || "나",
      budget: parsedBudget > 0 ? parsedBudget : 1_200_000,
    });
    setStep("choice");
  };

  return (
    <Modal visible={visible} animationType="fade" transparent statusBarTranslucent>
      <KeyboardAvoidingView
        style={[styles.backdrop, { backgroundColor: "rgba(0, 0, 0, 0.65)" }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            {step === "choice" ? (
              <>
                <View style={[styles.badge, { backgroundColor: colors["surface-2"] }]}>
                  <AppText weight="bold" size={12} tone="ai">
                    Planny 시작하기
                  </AppText>
                </View>

                <AppText weight="bold" size={22} style={styles.title}>
                  일정을 넣으면 이번 달 예산에{"\n"}미치는 영향을 먼저 알려드려요
                </AppText>

                <AppText size={14} tone="ink-2" style={styles.body}>
                  내 한 달 예산으로 바로 시작하거나, 샘플 데이터로 먼저 둘러볼 수 있어요. 로그인하지
                  않아도 모든 기록은 이 기기에 안전하게 저장돼요.
                </AppText>

                <View style={styles.actions}>
                  <Pressable
                    onPress={() => setStep("fresh")}
                    style={[styles.primaryButton, { backgroundColor: colors["primary-fill"] }]}
                  >
                    <AppText weight="semibold" size={15} tone="on-primary">
                      내 예산으로 바로 시작하기
                    </AppText>
                  </Pressable>

                  <Pressable
                    onPress={() => completeOnboarding({ mode: "sample" })}
                    style={[
                      styles.secondaryButton,
                      { backgroundColor: colors["surface-2"], borderColor: colors.line },
                    ]}
                  >
                    <AppText weight="semibold" size={14}>
                      샘플 데이터로 먼저 둘러보기
                    </AppText>
                  </Pressable>

                  {auth.serverConfigured && (
                    <Pressable onPress={onPressLogin} style={styles.textButton}>
                      <AppText weight="semibold" size={14} tone="primary">
                        이미 계정이 있어요 · 로그인하기
                      </AppText>
                    </Pressable>
                  )}
                </View>

                <AppText size={12} tone="muted" style={styles.footerNote}>
                  나중에 설정 화면에서 언제든 바꾸거나 로그인할 수 있어요.
                </AppText>
              </>
            ) : (
              <>
                <View style={styles.freshHeader}>
                  <AppText weight="bold" size={19}>
                    내 소비 기준 정하기
                  </AppText>
                  <Pressable onPress={() => setStep("choice")} hitSlop={8}>
                    <AppText weight="medium" size={13} tone="muted">
                      뒤로
                    </AppText>
                  </Pressable>
                </View>

                <View style={styles.field}>
                  <AppText weight="medium" size={13} tone="ink-2">
                    이름 또는 닉네임 (선택)
                  </AppText>
                  <TextInput
                    value={userName}
                    onChangeText={setUserName}
                    maxLength={20}
                    placeholder="예: 서영"
                    placeholderTextColor={colors.muted}
                    style={[
                      styles.input,
                      { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                    ]}
                  />
                </View>

                <View style={styles.field}>
                  <AppText weight="medium" size={13} tone="ink-2">
                    한 달 생활비 예산 (원)
                  </AppText>
                  <TextInput
                    value={budgetText}
                    onChangeText={(text) => setBudgetText(text.replace(/[^0-9]/g, ""))}
                    keyboardType="number-pad"
                    placeholder="1200000"
                    placeholderTextColor={colors.muted}
                    style={[
                      styles.input,
                      { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                    ]}
                  />
                  <AppText size={12} tone="primary">
                    {formatWon(parsedBudget > 0 ? parsedBudget : 1_200_000)}
                  </AppText>
                  <View style={styles.presetRow}>
                    {BUDGET_PRESETS.map((amount) => (
                      <Pressable
                        key={amount}
                        onPress={() => setBudgetText(String(amount))}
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

                <Pressable
                  onPress={handleStartFresh}
                  style={[styles.primaryButton, { backgroundColor: colors["primary-fill"] }]}
                >
                  <AppText weight="semibold" size={15} tone="on-primary">
                    이 예산으로 시작하기
                  </AppText>
                </Pressable>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    padding: 16,
  },
  sheet: {
    borderRadius: 24,
    borderWidth: 1,
    maxHeight: "88%",
    overflow: "hidden",
  },
  sheetContent: {
    padding: 22,
    gap: 14,
  },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  title: {
    lineHeight: 30,
  },
  body: {
    lineHeight: 21,
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
  primaryButton: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  secondaryButton: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 13,
    alignItems: "center",
  },
  textButton: {
    paddingVertical: 8,
    alignItems: "center",
  },
  footerNote: {
    textAlign: "center",
  },
  freshHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  field: {
    gap: 6,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.regular,
    fontSize: 15,
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 2,
  },
  presetChip: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
});

// 첫 방문 또는 기준 재설정 시 열리는 '이번 달 상자' 3단계 온보딩 모달.
// 1단계: 예산(상자 크기) → 2단계: 평소 생활비 3문항(흐린 물건 채우기) → 3단계: 첫 약속 담아 보기.
// 설정에서 다시 열거나 로그인한 상태에서는 기존 기록을 건드리지 않고 mode: "update"로 기준만 저장한다.

import { Ionicons } from "@expo/vector-icons";
import {
  CAFE_DELIVERY_OPTIONS,
  DEFAULT_SPENDING_QUIZ_ANSWERS,
  LUNCH_OPTIONS,
  ONBOARDING_EVENT_PRESETS,
  TRANSPORT_OPTIONS,
  buildDailyBaseline,
  dailyBaselineTotal,
  hasDailyBaseline,
  type DailyBaseline,
  type QuizOption,
  type SpendingQuizAnswers,
} from "@planny/core/daily-baseline";
import { monthKey, parseISODate } from "@planny/core/date";
import { computeMonthForecast, predictionTotal } from "@planny/core/forecast";
import { formatCompact, formatWon } from "@planny/core/format";
import { buildHistorySummary } from "@planny/core/history";
import { buildMonthBox } from "@planny/core/month-box";
import { MAX_TEXT_LENGTH } from "@planny/core/predict/limits";
import { mockPredict } from "@planny/core/predict/mock";
import type { AppData, EventPrediction } from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MonthBoxView } from "@/box/MonthBoxView";
import { AppText } from "@/components/AppText";
import { DashedLine } from "@/components/DashedLine";
import { DisplayText } from "@/components/DisplayText";
import { Chip, Input, WideButton } from "@/components/form";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useAppTheme } from "@/theme/ThemeProvider";

const BUDGET_PRESETS = [800_000, 1_200_000, 1_500_000, 2_000_000] as const;

type Step = "welcome" | "budget" | "quiz" | "firstEvent";

function pickClosest<V extends string>(options: readonly QuizOption<V>[], actual: number, fallback: V): V {
  if (actual <= 0) return fallback;
  let best = options[0];
  let bestDiff = Math.abs(dailyBaselineTotal(best.daily) - actual);
  for (const option of options.slice(1)) {
    const diff = Math.abs(dailyBaselineTotal(option.daily) - actual);
    if (diff < bestDiff) {
      best = option;
      bestDiff = diff;
    }
  }
  return best.value;
}

function inferQuizAnswers(baseline: DailyBaseline): Partial<SpendingQuizAnswers> {
  if (!hasDailyBaseline(baseline)) return {};
  return {
    lunch: pickClosest(LUNCH_OPTIONS, baseline.meal ?? 0, DEFAULT_SPENDING_QUIZ_ANSWERS.lunch),
    cafeDelivery: pickClosest(
      CAFE_DELIVERY_OPTIONS,
      (baseline.cafe ?? 0) + (baseline.delivery ?? 0),
      DEFAULT_SPENDING_QUIZ_ANSWERS.cafeDelivery,
    ),
    transport: pickClosest(TRANSPORT_OPTIONS, baseline.transport ?? 0, DEFAULT_SPENDING_QUIZ_ANSWERS.transport),
  };
}

export interface OnboardingModalProps {
  visible: boolean;
  onPressLogin: () => void;
}

export function OnboardingModal({ visible, onPressLogin }: OnboardingModalProps) {
  return (
    <Modal visible={visible} animationType="slide" statusBarTranslucent>
      {visible && <OnboardingFlow onPressLogin={onPressLogin} />}
    </Modal>
  );
}

function OnboardingFlow({ onPressLogin }: { onPressLogin: () => void }) {
  const {
    data,
    today,
    fixedExpenses,
    savedGoals,
    monthlyBudgets,
    dailyBaseline,
    auth,
    onboardingReopened,
    completeOnboarding,
    dismissOnboarding,
  } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();

  const isAdjusting = onboardingReopened || auth.authenticated;

  const [step, setStep] = useState<Step>(isAdjusting ? "budget" : "welcome");
  const [userName, setUserName] = useState(() => (isAdjusting && data.userName !== "나" ? data.userName : ""));
  const [budgetText, setBudgetText] = useState(() => String(isAdjusting ? data.budget : 1_200_000));
  const [quiz, setQuiz] = useState<Partial<SpendingQuizAnswers>>(() =>
    isAdjusting ? inferQuizAnswers(dailyBaseline) : {},
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(ONBOARDING_EVENT_PRESETS[0].id);
  const [customEventText, setCustomEventText] = useState("");

  const month = monthKey(today);
  const monthNumber = parseISODate(today).m;
  const parsedBudget = Math.max(0, Math.round(Number(budgetText.replace(/[^0-9]/g, "")) || 0));
  const activeBudget = parsedBudget > 0 ? parsedBudget : isAdjusting ? data.budget : 1_200_000;

  const previewBaseline = useMemo(() => buildDailyBaseline(quiz), [quiz]);
  const dailyTotal = dailyBaselineTotal(previewBaseline);

  const previewData: AppData = useMemo(
    () =>
      isAdjusting
        ? { ...data, budget: activeBudget }
        : { userName: userName.trim() || "나", budget: activeBudget, transactions: [], events: [] },
    [activeBudget, data, isAdjusting, userName],
  );

  const activeEventText = useMemo(() => {
    const custom = customEventText.trim();
    if (custom) return custom.slice(0, MAX_TEXT_LENGTH);
    if (!selectedPresetId) return "";
    return ONBOARDING_EVENT_PRESETS.find((preset) => preset.id === selectedPresetId)?.text ?? "";
  }, [customEventText, selectedPresetId]);

  const firstEventPrediction: EventPrediction | null = useMemo(() => {
    if (step !== "firstEvent" || !activeEventText) return null;
    return mockPredict({
      text: activeEventText,
      defaultDate: today,
      today,
      history: buildHistorySummary(previewData, today, previewBaseline),
    });
  }, [activeEventText, previewBaseline, previewData, step, today]);

  // 단계에 맞게 상자에 들어가는 요소(예산만 → 흐린 생활비 → 첫 약속)를 실시간으로 계산한다
  const boxBaseline = step === "welcome" || step === "budget" ? (isAdjusting ? dailyBaseline : undefined) : previewBaseline;
  const previewForecast = useMemo(
    () =>
      computeMonthForecast(previewData, month, today, {
        fixedExpenses: isAdjusting ? fixedExpenses : [],
        adjustments: isAdjusting ? savedGoals[month] : undefined,
        monthlyBudgets: isAdjusting ? monthlyBudgets : undefined,
        dailyBaseline: boxBaseline,
        extraEvent: firstEventPrediction,
      }),
    [boxBaseline, firstEventPrediction, fixedExpenses, isAdjusting, month, monthlyBudgets, previewData, savedGoals, today],
  );

  const previewBox = useMemo(
    () =>
      buildMonthBox(previewData, previewForecast, today, {
        fixedExpenses: isAdjusting ? fixedExpenses : [],
        extraEvent: firstEventPrediction,
      }),
    [firstEventPrediction, fixedExpenses, isAdjusting, previewData, previewForecast, today],
  );

  const over = previewBox.balance < 0;
  const totalSteps = isAdjusting ? 2 : 3;
  const stepNumber = step === "budget" ? 1 : step === "quiz" ? 2 : 3;

  const finishOnboarding = (includeEvent: boolean) => {
    const cleanName = userName.trim() || (isAdjusting ? data.userName : "나") || "나";
    if (isAdjusting) {
      completeOnboarding({
        mode: "update",
        userName: cleanName,
        budget: activeBudget,
        dailyBaseline: previewBaseline,
      });
      return;
    }
    completeOnboarding({
      mode: "fresh",
      userName: cleanName,
      budget: activeBudget,
      dailyBaseline: previewBaseline,
      firstEvent: includeEvent && firstEventPrediction ? { prediction: firstEventPrediction, source: "mock" } : undefined,
    });
  };

  if (step === "welcome") {
    return (
      <View
        style={[
          styles.screen,
          { backgroundColor: colors.page, paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 16) + 8 },
        ]}
      >
        <View style={styles.welcomeHead}>
          <AppText weight="bold" size={16} tone="primary">
            Planny
          </AppText>
          <DisplayText size={34}>{monthNumber}월 상자 만들기</DisplayText>
          <AppText size={16} tone="ink-2" style={styles.subtitle}>
            일정을 넣으면 이번 달 예산에 얼마나 남는지{"\n"}물건이 쌓이는 상자로 바로 보여 드려요
          </AppText>
        </View>

        <DashedLine color={colors["ink-2"]} />
        <View style={styles.welcomeBox}>
          <MonthBoxView
            items={previewBox.items}
            capacity={previewBox.capacity}
            selectedId={null}
            onSelect={() => {}}
            eaten={false}
            active
            reduceMotion={reduceMotion}
            over={false}
            accessibilityLabel={`${monthNumber}월 상자 미리보기`}
            accessibilityValue=""
          />
          <View pointerEvents="none" style={styles.boxHint}>
            <AppText size={14} tone="ink-2">
              예산만큼 상자가 생기고, 약속과 생활비가 차곡차곡 쌓여요
            </AppText>
          </View>
        </View>

        <View style={styles.welcomeActions}>
          <WideButton label="내 상자 만들기" onPress={() => setStep("budget")} />
          <WideButton
            label="샘플로 먼저 둘러보기"
            kind="sub"
            onPress={() => completeOnboarding({ mode: "sample" })}
          />
          {auth.serverConfigured && (
            <Pressable
              onPress={onPressLogin}
              accessibilityRole="button"
              style={styles.textLink}
            >
              <AppText weight="semibold" size={14} tone="primary">
                이미 계정이 있어요 · 로그인하기
              </AppText>
            </Pressable>
          )}
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.page, paddingTop: insets.top + 10 }]}
      behavior="padding"
    >
      {/* 상단 내비게이션 */}
      <View style={styles.topBar}>
        <Pressable
          onPress={() => {
            if (step === "budget") {
              if (isAdjusting) dismissOnboarding();
              else setStep("welcome");
            } else if (step === "quiz") {
              setStep("budget");
            } else {
              setStep("quiz");
            }
          }}
          hitSlop={10}
          accessibilityRole="button"
          style={styles.topAction}
        >
          <Ionicons name={step === "budget" && isAdjusting ? "close" : "chevron-back"} size={20} color={colors.ink} />
          <AppText weight="medium" size={15}>
            {step === "budget" && isAdjusting ? "닫기" : "이전"}
          </AppText>
        </Pressable>

        <AppText weight="semibold" size={14} tone="muted">
          {stepNumber} / {totalSteps}
        </AppText>

        {!isAdjusting && (step === "quiz" || step === "firstEvent") ? (
          <Pressable
            onPress={() => {
              if (step === "quiz") setStep("firstEvent");
              else finishOnboarding(false);
            }}
            hitSlop={10}
            accessibilityRole="button"
          >
            <AppText weight="medium" size={14} tone="muted">
              건너뛰기
            </AppText>
          </Pressable>
        ) : (
          <View style={styles.topSpacer} />
        )}
      </View>

      {/* 실시간 이번 달 상자 미리보기 */}
      <View style={styles.previewHead}>
        {step === "budget" ? (
          <>
            <AppText weight="medium" size={15} tone="ink-2">
              {monthNumber}월 상자 크기
            </AppText>
            <DisplayText size={32}>{formatWon(activeBudget)}</DisplayText>
          </>
        ) : step === "quiz" ? (
          <>
            <AppText weight="medium" size={15} tone="ink-2">
              {dailyTotal > 0 ? `하루 생활비 약 ${formatWon(dailyTotal)} 기준` : "평소 하루에 쓰는 돈을 골라 주세요"}
            </AppText>
            <DisplayText size={30} tone={over ? "critical" : "ink"}>
              {over
                ? `${formatCompact(-previewBox.balance)}원 모자라요`
                : `${formatCompact(previewBox.balance)}원 남을 것 같아요`}
            </DisplayText>
          </>
        ) : (
          <>
            <AppText weight="medium" size={15} tone="ink-2">
              {firstEventPrediction
                ? `${firstEventPrediction.title} · 예상 ${formatWon(predictionTotal(firstEventPrediction))}`
                : "첫 약속을 하나 담아 볼까요?"}
            </AppText>
            <DisplayText size={30} tone={over ? "critical" : "ink"}>
              {over
                ? `${formatCompact(-previewBox.balance)}원 모자라요`
                : `${formatCompact(previewBox.balance)}원 남을 것 같아요`}
            </DisplayText>
          </>
        )}
      </View>

      <DashedLine color={over ? colors.critical : colors["ink-2"]} />
      <View style={styles.previewBox}>
        <MonthBoxView
          items={previewBox.items}
          capacity={previewBox.capacity}
          selectedId={null}
          onSelect={() => {}}
          eaten={false}
          active
          reduceMotion={reduceMotion}
          over={over}
          accessibilityLabel={`${monthNumber}월 상자 미리보기, ${over ? "예산 초과" : "예산 여유"}`}
          accessibilityValue={formatWon(Math.abs(previewBox.balance))}
        />
        <View pointerEvents="none" style={styles.boxHint}>
          <AppText size={13} tone="ink-2">
            {step === "budget"
              ? "예산에 맞춰 상자 크기가 정해져요"
              : step === "quiz"
                ? "답을 고를 때마다 흐린 물건이 상자에 쌓여요"
                : "첫 약속이 떨어지면 남는 돈이 바로 바뀌어요"}
          </AppText>
        </View>
      </View>

      {/* 단계별 입력 영역 */}
      <ScrollView
        style={styles.formScroll}
        contentContainerStyle={[styles.formContent, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
        keyboardShouldPersistTaps="handled"
      >
        {isAdjusting && step === "budget" && (
          <View style={[styles.noticeBanner, { backgroundColor: colors["surface-2"] }]}>
            <AppText size={13} tone="ink-2" style={styles.noticeText}>
              기존 지출과 일정은 그대로 두고, 예산과 하루 생활비 기준만 업데이트해요.
            </AppText>
          </View>
        )}

        {step === "budget" && (
          <View style={styles.section}>
            <View style={styles.field}>
              <AppText weight="semibold" size={14} tone="ink-2">
                한 달 생활비 예산 (원)
              </AppText>
              <Input
                value={budgetText}
                onChangeText={(text) => setBudgetText(text.replace(/[^0-9]/g, ""))}
                keyboardType="number-pad"
                placeholder="1200000"
                accessibilityLabel="한 달 생활비 예산"
              />
              <View style={styles.chipRow}>
                {BUDGET_PRESETS.map((amount) => (
                  <Chip
                    key={amount}
                    label={`${amount / 10_000}만원`}
                    active={activeBudget === amount}
                    onPress={() => setBudgetText(String(amount))}
                  />
                ))}
              </View>
            </View>

            <View style={styles.field}>
              <AppText weight="semibold" size={14} tone="ink-2">
                이름 또는 닉네임 (선택)
              </AppText>
              <Input
                value={userName}
                onChangeText={setUserName}
                maxLength={20}
                placeholder="예: 서영"
                accessibilityLabel="이름 또는 닉네임"
              />
            </View>

            <WideButton label="다음 · 평소 생활비 정하기" onPress={() => setStep("quiz")} />
          </View>
        )}

        {step === "quiz" && (
          <View style={styles.section}>
            <AppText size={13} tone="muted" style={styles.quizDesc}>
              첫 주에 기록이 적어도 예측이 튀지 않게 기준만 잡아요. 실제 지출이 쌓이면 자연스럽게 내 평균으로 바뀌어요.
            </AppText>

            <QuizGroup
              title="1. 평소 식사·점심은 어떤 편인가요?"
              options={LUNCH_OPTIONS}
              value={quiz.lunch}
              onSelect={(lunch) => setQuiz((prev) => ({ ...prev, lunch }))}
            />
            <QuizGroup
              title="2. 카페·배달은 얼마나 자주 쓰나요?"
              options={CAFE_DELIVERY_OPTIONS}
              value={quiz.cafeDelivery}
              onSelect={(cafeDelivery) => setQuiz((prev) => ({ ...prev, cafeDelivery }))}
            />
            <QuizGroup
              title="3. 평소 이동·교통은 주로 어떻게 하나요?"
              options={TRANSPORT_OPTIONS}
              value={quiz.transport}
              onSelect={(transport) => setQuiz((prev) => ({ ...prev, transport }))}
            />

            {isAdjusting ? (
              <WideButton label="기준 저장하기" onPress={() => finishOnboarding(false)} />
            ) : (
              <WideButton
                label={dailyTotal > 0 ? "다음 · 첫 약속 담아 보기" : "기본값 없이 다음으로"}
                onPress={() => setStep("firstEvent")}
              />
            )}
          </View>
        )}

        {step === "firstEvent" && (
          <View style={styles.section}>
            <AppText weight="semibold" size={14} tone="ink-2">
              다가오는 약속을 하나 골라 보세요
            </AppText>
            <View style={styles.chipRow}>
              {ONBOARDING_EVENT_PRESETS.map((preset) => {
                const active = customEventText.trim() === "" && selectedPresetId === preset.id;
                return (
                  <Chip
                    key={preset.id}
                    label={preset.label}
                    active={active}
                    onPress={() => {
                      setCustomEventText("");
                      setSelectedPresetId((prev) => (prev === preset.id ? null : preset.id));
                    }}
                  />
                );
              })}
            </View>

            <View style={styles.field}>
              <AppText weight="semibold" size={14} tone="ink-2">
                또는 직접 적어 보기 (선택)
              </AppText>
              <Input
                value={customEventText}
                onChangeText={setCustomEventText}
                maxLength={MAX_TEXT_LENGTH}
                placeholder="예: 토요일 친구랑 성수동 저녁"
                accessibilityLabel="첫 약속 직접 입력"
              />
            </View>

            <WideButton
              label={firstEventPrediction ? "이 약속 담고 시작하기" : "내 상자 시작하기"}
              onPress={() => finishOnboarding(Boolean(firstEventPrediction))}
            />
            {firstEventPrediction && (
              <Pressable onPress={() => finishOnboarding(false)} accessibilityRole="button" style={styles.textLink}>
                <AppText weight="medium" size={14} tone="muted">
                  약속은 나중에 넣을게요
                </AppText>
              </Pressable>
            )}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function QuizGroup<V extends string>({
  title,
  options,
  value,
  onSelect,
}: {
  title: string;
  options: readonly QuizOption<V>[];
  value: V | undefined;
  onSelect: (next: V) => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.quizGroup}>
      <AppText weight="semibold" size={14}>
        {title}
      </AppText>
      <View style={styles.quizRow}>
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <Pressable
              key={opt.value}
              onPress={() => onSelect(opt.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                styles.quizCard,
                {
                  backgroundColor: active ? colors["primary-fill"] : colors["surface-2"],
                  borderColor: active ? colors["primary-fill"] : colors.line,
                },
              ]}
            >
              <AppText weight={active ? "bold" : "semibold"} size={13} tone={active ? "on-primary" : "ink"}>
                {opt.label}
              </AppText>
              <AppText size={11} tone={active ? "on-primary" : "muted"}>
                {opt.hint}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  welcomeHead: { paddingHorizontal: 22, paddingBottom: 14, gap: 4 },
  subtitle: { lineHeight: 23, marginTop: 4 },
  welcomeBox: { flex: 1, minHeight: 180 },
  welcomeActions: { paddingHorizontal: 22, paddingTop: 14, gap: 10 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 6,
  },
  topAction: { flexDirection: "row", alignItems: "center", gap: 4, minWidth: 56 },
  topSpacer: { minWidth: 56 },
  previewHead: { paddingHorizontal: 22, paddingBottom: 10, gap: 2 },
  previewBox: { height: 175 },
  boxHint: { position: "absolute", left: 22, right: 22, top: 8 },
  formScroll: { flex: 1 },
  formContent: { paddingHorizontal: 22, paddingTop: 16, gap: 14 },
  noticeBanner: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 },
  noticeText: { lineHeight: 19 },
  section: { gap: 14 },
  field: { gap: 8 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quizDesc: { lineHeight: 19 },
  quizGroup: { gap: 8 },
  quizRow: { flexDirection: "row", gap: 8 },
  quizCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 11,
    gap: 4,
  },
  textLink: { alignItems: "center", paddingVertical: 8 },
});

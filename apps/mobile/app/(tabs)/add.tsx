import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { addDays, formatDateKo, formatMonthKo, isSupportedDate, monthKey } from "@planny/core/date";
import { computeMonthForecast, predictionTotal } from "@planny/core/forecast";
import { formatSignedWon, formatWon } from "@planny/core/format";
import { buildHistorySummary } from "@planny/core/history";
import { MAX_TEXT_LENGTH } from "@planny/core/predict/limits";
import {
  CATEGORIES,
  EVENT_TYPES,
  type Category,
  type EventPrediction,
  type EventType,
  type ISODate,
  type PredictResponse,
  type PredictedItem,
} from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { BudgetStatusBadge } from "@/components/BudgetStatusBadge";
import { predictMobileEvent } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";
import { FONTS } from "@/theme/typography";

const EXAMPLES = [
  "이번 주 토요일 성수동 친구 모임",
  "다음 달 5일부터 부산 2박 3일 여행",
  "금요일 저녁 회사 회식",
];

const MAX_AMOUNT = 100_000_000;

export default function AddEventScreen() {
  const { data, today, fixedExpenses, savedGoals, monthlyBudgets, auth, addEvent } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { date: dateParam } = useLocalSearchParams<{ date?: string }>();

  const [text, setText] = useState("");
  const [pickedDate, setPickedDate] = useState<ISODate | null>(null);
  const [lastDateParam, setLastDateParam] = useState(dateParam);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<PredictResponse | null>(null);
  const [draft, setDraft] = useState<EventPrediction | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (dateParam !== lastDateParam) {
    setLastDateParam(dateParam);
    setPickedDate(null);
  }

  const defaultDate: ISODate = pickedDate ?? (isSupportedDate(dateParam) ? dateParam : today);
  const setDefaultDate = (next: ISODate) => setPickedDate(next);

  const impactMonth = draft && isSupportedDate(draft.startDate) ? monthKey(draft.startDate) : monthKey(today);

  const forecastBefore = useMemo(
    () =>
      computeMonthForecast(data, impactMonth, today, {
        fixedExpenses,
        adjustments: savedGoals[impactMonth],
        monthlyBudgets,
      }),
    [data, fixedExpenses, impactMonth, monthlyBudgets, savedGoals, today],
  );

  const forecastAfter = useMemo(
    () =>
      draft
        ? computeMonthForecast(data, impactMonth, today, {
            fixedExpenses,
            adjustments: savedGoals[impactMonth],
            monthlyBudgets,
            extraEvent: draft,
          })
        : null,
    [data, draft, fixedExpenses, impactMonth, monthlyBudgets, savedGoals, today],
  );

  const runPredict = async (inputText: string) => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      setError("일정 내용을 입력해 주세요.");
      return;
    }
    if (!isSupportedDate(defaultDate)) {
      setError("기준 날짜를 YYYY-MM-DD 형식으로 맞춰 주세요.");
      return;
    }

    setText(trimmed);
    setError(null);
    setLoading(true);
    const history = buildHistorySummary(data, today);
    const res = await predictMobileEvent(
      {
        text: trimmed.slice(0, MAX_TEXT_LENGTH),
        defaultDate,
        today,
        history,
      },
      auth.authenticated,
    );
    setLoading(false);
    setResponse(res);
    setDraft({
      ...res.prediction,
      items: res.prediction.items.map((item) => ({ ...item })),
    });
  };

  const updateDraft = (patch: Partial<EventPrediction>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const updateItem = (index: number, patch: Partial<PredictedItem>) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item, i) => (i === index ? { ...item, ...patch } : item)),
          }
        : prev,
    );
  };

  const addItem = () => {
    setDraft((prev) =>
      prev ? { ...prev, items: [...prev.items, { category: "meal", label: "추가 항목", amount: 0 }] } : prev,
    );
  };

  const removeItem = (index: number) => {
    setDraft((prev) =>
      prev ? { ...prev, items: prev.items.filter((_, i) => i !== index) } : prev,
    );
  };

  const dateRangeValid =
    draft !== null &&
    isSupportedDate(draft.startDate) &&
    isSupportedDate(draft.endDate) &&
    draft.endDate >= draft.startDate;

  const handleSave = () => {
    if (!draft || !response) return;
    const cleanTitle = draft.title.trim();
    if (!cleanTitle) {
      setError("일정 제목을 입력해 주세요.");
      return;
    }
    if (!dateRangeValid) {
      setError("시작일과 종료일을 확인해 주세요.");
      return;
    }

    const cleanPrediction: EventPrediction = {
      ...draft,
      title: cleanTitle.slice(0, 200),
      location: draft.location?.trim() ? draft.location.trim().slice(0, 100) : null,
      items: draft.items
        .filter((item) => item.label.trim().length > 0)
        .map((item) => ({
          category: item.category,
          label: item.label.trim().slice(0, 60),
          amount: Math.max(0, Math.min(Math.round(item.amount), MAX_AMOUNT)),
        })),
    };

    const created = addEvent(cleanPrediction, response.source);
    setText("");
    setResponse(null);
    setDraft(null);
    setError(null);
    router.push({ pathname: "/events/[id]", params: { id: created.id } });
  };

  const totalAmount = draft ? predictionTotal(draft) : 0;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.page }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 14 }]}
      >
        <View style={styles.header}>
          <View>
            <AppText weight="bold" size={24}>
              일정 추가
            </AppText>
            <AppText size={13} tone="muted">
              일정을 문장으로 적으면 예상 지출과 예산 영향을 계산해 드려요
            </AppText>
          </View>
        </View>

        {!draft ? (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <View style={styles.modeRow}>
              <View style={[styles.modeBadge, { backgroundColor: colors["surface-2"] }]}>
                <AppText weight="semibold" size={11} tone={auth.authenticated ? "ai" : "ink-2"}>
                  {auth.authenticated ? "로그인됨 · AI 예측 사용" : "비로그인 · 기기 규칙 예측"}
                </AppText>
              </View>
            </View>

            <View style={styles.field}>
              <AppText weight="medium" size={13} tone="ink-2">
                어떤 일정인가요?
              </AppText>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="예: 토요일 민지랑 성수동 저녁 모임"
                placeholderTextColor={colors.muted}
                multiline
                maxLength={MAX_TEXT_LENGTH}
                style={[
                  styles.textarea,
                  { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                ]}
              />
            </View>

            <View style={styles.field}>
              <AppText weight="medium" size={13} tone="ink-2">
                기준 날짜 {isSupportedDate(defaultDate) ? `· ${formatDateKo(defaultDate)}` : ""}
              </AppText>
              <View style={styles.dateRow}>
                <Pressable
                  onPress={() => isSupportedDate(defaultDate) && setDefaultDate(addDays(defaultDate, -1))}
                  style={[styles.stepBtn, { backgroundColor: colors["surface-2"] }]}
                >
                  <AppText weight="semibold" size={12} tone="ink-2">
                    -1일
                  </AppText>
                </Pressable>
                <TextInput
                  value={defaultDate}
                  onChangeText={setDefaultDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    styles.dateInput,
                    { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                  ]}
                />
                <Pressable
                  onPress={() => isSupportedDate(defaultDate) && setDefaultDate(addDays(defaultDate, 1))}
                  style={[styles.stepBtn, { backgroundColor: colors["surface-2"] }]}
                >
                  <AppText weight="semibold" size={12} tone="ink-2">
                    +1일
                  </AppText>
                </Pressable>
              </View>
            </View>

            <View style={styles.examples}>
              <AppText size={12} tone="muted">
                예시 눌러서 바로 해보기
              </AppText>
              <View style={styles.exampleList}>
                {EXAMPLES.map((example) => (
                  <Pressable
                    key={example}
                    onPress={() => void runPredict(example)}
                    style={[styles.exampleChip, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
                  >
                    <AppText size={12} tone="ink-2">
                      {example}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>

            {error && (
              <AppText size={13} tone="critical">
                {error}
              </AppText>
            )}

            <Pressable
              disabled={loading}
              onPress={() => void runPredict(text)}
              style={[styles.primaryButton, { backgroundColor: colors["primary-fill"] }]}
            >
              {loading ? (
                <ActivityIndicator color={colors["on-primary"]} />
              ) : (
                <AppText weight="semibold" size={15} tone="on-primary">
                  예상 지출 계산하기
                </AppText>
              )}
            </Pressable>
          </View>
        ) : (
          <>
            {/* 예측 출처 및 안내 */}
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <View style={styles.resultTop}>
                <View style={[styles.modeBadge, { backgroundColor: colors["surface-2"] }]}>
                  <AppText
                    weight="semibold"
                    size={12}
                    tone={response?.source === "ai" ? "ai" : "ink-2"}
                  >
                    {response?.source === "ai" ? "AI 예측 결과" : "기기 규칙 예측 결과"}
                  </AppText>
                </View>
                <Pressable
                  onPress={() => {
                    setDraft(null);
                    setResponse(null);
                    setError(null);
                  }}
                >
                  <AppText weight="medium" size={13} tone="muted">
                    다시 입력
                  </AppText>
                </Pressable>
              </View>

              {response?.notice && (
                <AppText size={12} tone="ink-2" style={styles.notice}>
                  {response.notice}
                </AppText>
              )}

              <View style={styles.totalBox}>
                <AppText size={12} tone="muted">
                  예상 지출 합계
                </AppText>
                <AppText weight="bold" size={26} tone="primary">
                  {formatWon(totalAmount)}
                </AppText>
              </View>

              {forecastAfter && (
                <View style={[styles.impactBox, { backgroundColor: colors["surface-2"] }]}>
                  <View style={styles.impactHeader}>
                    <AppText weight="semibold" size={13}>
                      {formatMonthKo(impactMonth)} 예상 잔액 변화
                    </AppText>
                    <BudgetStatusBadge status={forecastAfter.status} />
                  </View>
                  <AppText size={13} tone="ink-2">
                    {formatSignedWon(forecastBefore.projectedBalance)} →{" "}
                    <AppText
                      weight="bold"
                      size={13}
                      tone={
                        forecastAfter.status === "over"
                          ? "critical"
                          : forecastAfter.status === "tight"
                            ? "warning"
                            : "good"
                      }
                    >
                      {formatSignedWon(forecastAfter.projectedBalance)}
                    </AppText>
                  </AppText>
                </View>
              )}
            </View>

            {/* 일정 기본 정보 수정 */}
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <AppText weight="semibold" size={15}>
                일정 정보
              </AppText>
              <View style={styles.field}>
                <AppText size={12} tone="muted">
                  제목
                </AppText>
                <TextInput
                  value={draft.title}
                  onChangeText={(title) => updateDraft({ title })}
                  style={[
                    styles.input,
                    { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                  ]}
                />
              </View>

              <View style={styles.twoCol}>
                <View style={[styles.field, styles.half]}>
                  <AppText size={12} tone="muted">
                    시작일
                  </AppText>
                  <TextInput
                    value={draft.startDate}
                    onChangeText={(startDate) => updateDraft({ startDate })}
                    autoCapitalize="none"
                    style={[
                      styles.input,
                      { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                    ]}
                  />
                </View>
                <View style={[styles.field, styles.half]}>
                  <AppText size={12} tone="muted">
                    종료일
                  </AppText>
                  <TextInput
                    value={draft.endDate}
                    onChangeText={(endDate) => updateDraft({ endDate })}
                    autoCapitalize="none"
                    style={[
                      styles.input,
                      { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.field}>
                <AppText size={12} tone="muted">
                  장소 (선택)
                </AppText>
                <TextInput
                  value={draft.location ?? ""}
                  onChangeText={(loc) => updateDraft({ location: loc || null })}
                  placeholder="예: 성수동"
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.input,
                    { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <AppText size={12} tone="muted">
                  일정 종류
                </AppText>
                <View style={styles.chipWrap}>
                  {EVENT_TYPES.map((type: EventType) => {
                    const active = draft.eventType === type;
                    return (
                      <Pressable
                        key={type}
                        onPress={() => updateDraft({ eventType: type })}
                        style={[
                          styles.chip,
                          { backgroundColor: active ? colors["primary-fill"] : colors["surface-2"] },
                        ]}
                      >
                        <AppText
                          weight={active ? "semibold" : "medium"}
                          size={12}
                          tone={active ? "on-primary" : "ink-2"}
                        >
                          {EVENT_TYPE_LABEL[type]}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            {/* 예상 항목 편집 */}
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
              <View style={styles.resultTop}>
                <AppText weight="semibold" size={15}>
                  예상 항목 ({draft.items.length})
                </AppText>
                <Pressable onPress={addItem}>
                  <AppText weight="semibold" size={13} tone="primary">
                    + 항목 추가
                  </AppText>
                </Pressable>
              </View>

              {draft.items.map((item, idx) => (
                <View
                  key={idx}
                  style={[styles.itemBox, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
                >
                  <View style={styles.itemRow}>
                    <TextInput
                      value={item.label}
                      onChangeText={(label) => updateItem(idx, { label })}
                      placeholder="항목명"
                      placeholderTextColor={colors.muted}
                      style={[
                        styles.input,
                        styles.itemLabelInput,
                        { backgroundColor: colors.surface, borderColor: colors.line, color: colors.ink },
                      ]}
                    />
                    <TextInput
                      value={String(item.amount)}
                      onChangeText={(v) =>
                        updateItem(idx, { amount: Number(v.replace(/[^0-9]/g, "")) || 0 })
                      }
                      keyboardType="number-pad"
                      style={[
                        styles.input,
                        styles.itemAmountInput,
                        { backgroundColor: colors.surface, borderColor: colors.line, color: colors.ink },
                      ]}
                    />
                    <Pressable onPress={() => removeItem(idx)} hitSlop={8}>
                      <Ionicons name="trash-outline" size={18} color={colors.muted} />
                    </Pressable>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
                    {CATEGORIES.map((cat: Category) => {
                      const active = item.category === cat;
                      return (
                        <Pressable
                          key={cat}
                          onPress={() => updateItem(idx, { category: cat })}
                          style={[
                            styles.smallChip,
                            { backgroundColor: active ? colors["primary-soft"] : colors.surface },
                          ]}
                        >
                          <AppText size={11} tone={active ? "primary" : "muted"}>
                            {CATEGORY_LABEL[cat]}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ))}

              {draft.reasons.length > 0 && (
                <View style={styles.reasonBox}>
                  <AppText weight="medium" size={12} tone="muted">
                    예측 근거
                  </AppText>
                  {draft.reasons.map((reason, idx) => (
                    <AppText key={idx} size={12} tone="ink-2">
                      • {reason}
                    </AppText>
                  ))}
                </View>
              )}

              {error && (
                <AppText size={13} tone="critical">
                  {error}
                </AppText>
              )}

              <Pressable
                onPress={handleSave}
                style={[styles.primaryButton, { backgroundColor: colors["primary-fill"] }]}
              >
                <AppText weight="semibold" size={15} tone="on-primary">
                  일정 저장하기 ({formatWon(totalAmount)})
                </AppText>
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 18,
    paddingBottom: 36,
    gap: 14,
  },
  header: {
    gap: 4,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  modeRow: {
    flexDirection: "row",
  },
  modeBadge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  field: {
    gap: 6,
  },
  textarea: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    minHeight: 84,
    textAlignVertical: "top",
    fontFamily: FONTS.regular,
    fontSize: 15,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.regular,
    fontSize: 14,
  },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stepBtn: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  dateInput: {
    flex: 1,
    textAlign: "center",
  },
  examples: {
    gap: 8,
  },
  exampleList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  exampleChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  primaryButton: {
    borderRadius: 13,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 2,
  },
  resultTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  notice: {
    lineHeight: 18,
  },
  totalBox: {
    gap: 2,
  },
  impactBox: {
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  impactHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  twoCol: {
    flexDirection: "row",
    gap: 10,
  },
  half: {
    flex: 1,
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  chip: {
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  itemBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  itemLabelInput: {
    flex: 1,
  },
  itemAmountInput: {
    width: 96,
    textAlign: "right",
  },
  catRow: {
    gap: 6,
  },
  smallChip: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  reasonBox: {
    gap: 4,
  },
});

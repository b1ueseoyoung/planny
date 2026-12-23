// 일정 넣기: 문장으로 적으면 얼마나 들지 보여 주고, 이번 달 상자에 떨어뜨려 남는 돈이 어떻게 바뀌는지 먼저 보여 준다.
import { Ionicons } from "@expo/vector-icons";
import { EVENT_TYPE_LABEL } from "@planny/core/categories";
import { addDays, dayLineKo, formatRangeKo, isSupportedDate, monthKey } from "@planny/core/date";
import { computeMonthForecast } from "@planny/core/forecast";
import { formatWon } from "@planny/core/format";
import { buildHistorySummary } from "@planny/core/history";
import { buildMonthBox, eventImpact, objectForEvent, type BoxObject } from "@planny/core/month-box";
import { MAX_TEXT_LENGTH } from "@planny/core/predict/limits";
import type { EventPrediction, ISODate, PredictResponse } from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Keyboard, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EventDropBox } from "@/box/EventDropBox";
import { ObjectImage } from "@/box/ObjectImage";
import { AppText } from "@/components/AppText";
import { DashedLine } from "@/components/DashedLine";
import { DisplayText } from "@/components/DisplayText";
import { cleanDraft, EventInfoFields, EventItemFields, type EventDraft } from "@/components/EventFields";
import { FormScreen } from "@/components/FormScreen";
import { Field, Input, WideButton } from "@/components/form";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { predictMobileEvent } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";

const EXAMPLES: { text: string; object: BoxObject }[] = [
  { text: "이번 주 토요일 성수동 친구 모임", object: "beer" },
  { text: "다음 달 5일부터 부산 2박 3일 여행", object: "suitcase" },
  { text: "금요일 저녁 회사 회식", object: "beer" },
];

/** 금액을 고치는 동안에는 상자를 다시 쌓지 않고, 손을 멈추면 이만큼 뒤에 쌓는다 */
const SETTLE_MS = 500;

export default function AddEventScreen() {
  const { data, today, dailyBaseline, auth, addEvent } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { date: dateParam } = useLocalSearchParams<{ date?: string }>();

  const [text, setText] = useState("");
  const [pickedDate, setPickedDate] = useState<ISODate | null>(null);
  const [lastDateParam, setLastDateParam] = useState(dateParam);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<PredictResponse | null>(null);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (dateParam !== lastDateParam) {
    setLastDateParam(dateParam);
    setPickedDate(null);
  }

  const defaultDate: ISODate = pickedDate ?? (isSupportedDate(dateParam) ? dateParam : today);
  const dateOk = isSupportedDate(defaultDate);

  const reset = () => {
    setDraft(null);
    setResponse(null);
    setError(null);
  };

  const runPredict = async (inputText: string) => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      setError("어떤 일정인지 먼저 적어 주세요");
      return;
    }
    if (!dateOk) {
      setError("날짜는 2026-12-26처럼 적어 주세요");
      return;
    }

    Keyboard.dismiss();
    setText(trimmed);
    setError(null);
    setLoading(true);
    const res = await predictMobileEvent(
      {
        text: trimmed.slice(0, MAX_TEXT_LENGTH),
        defaultDate,
        today,
        history: buildHistorySummary(data, today, dailyBaseline),
      },
      auth.authenticated,
    );
    setLoading(false);
    setResponse(res);
    const { title, startDate, endDate, eventType, location, items } = res.prediction;
    setDraft({ title, startDate, endDate, eventType, location: location ?? "", items });
  };

  const handleSave = () => {
    if (!draft || !response) return;
    if (!draft.title.trim()) {
      setError("일정 제목을 적어 주세요");
      return;
    }
    if (!datesValid(draft)) {
      setError("날짜는 2026-12-26처럼 적고, 끝나는 날은 시작하는 날보다 빠를 수 없어요");
      return;
    }
    const created = addEvent({ ...response.prediction, ...cleanDraft(draft) }, response.source);
    setText("");
    reset();
    router.push({ pathname: "/events/[id]", params: { id: created.id } });
  };

  if (draft && response) {
    return (
      <PredictedEvent
        response={response}
        draft={draft}
        error={error}
        onChange={(patch) => {
          setError(null);
          setDraft({ ...draft, ...patch });
        }}
        onBack={reset}
        onSave={handleSave}
      />
    );
  }

  return (
    <FormScreen contentContainerStyle={[styles.ask, { paddingTop: insets.top + 14 }]}>
      <View style={styles.askTitle}>
        <AppText weight="bold" size={28} style={styles.title}>
          무엇을 넣을까요?
        </AppText>
        <AppText size={16} tone="ink-2">
          언제 무엇을 하는지 적으면 얼마나 들지 알려 드려요
        </AppText>
      </View>

      <Input
        value={text}
        onChangeText={(value) => {
          setError(null);
          setText(value);
        }}
        placeholder="예: 토요일 민지랑 성수동 저녁"
        accessibilityLabel="어떤 일정인가요?"
        multiline
        maxLength={MAX_TEXT_LENGTH}
        style={styles.textarea}
      />
      {error && (
        <AppText size={15} tone="critical" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
      <WideButton
        label={loading ? "얼마나 들지 보고 있어요" : "얼마나 들지 보기"}
        disabled={loading}
        onPress={() => void runPredict(text)}
      />

      <View style={styles.examples}>
        <AppText weight="bold" size={18}>
          눌러서 바로 해 보기
        </AppText>
        {EXAMPLES.map((example) => (
          <Pressable
            key={example.text}
            disabled={loading}
            onPress={() => void runPredict(example.text)}
            accessibilityRole="button"
            style={styles.example}
          >
            <ObjectImage object={example.object} size={44} />
            <AppText weight="medium" size={16} style={styles.flex}>
              {example.text}
            </AppText>
            <Ionicons name="chevron-forward" size={17} color={colors.muted} />
          </Pressable>
        ))}
      </View>

      <Field label="날짜를 안 적으면 이날로 넣어요">
        <View style={styles.dateRow}>
          <DateStep
            label="하루 전"
            icon="chevron-back"
            onPress={() => dateOk && setPickedDate(addDays(defaultDate, -1))}
          />
          <Input
            value={defaultDate}
            onChangeText={setPickedDate}
            autoCapitalize="none"
            accessibilityLabel="기본 날짜"
            style={styles.dateInput}
          />
          <DateStep
            label="하루 뒤"
            icon="chevron-forward"
            onPress={() => dateOk && setPickedDate(addDays(defaultDate, 1))}
          />
        </View>
        {dateOk && (
          <AppText size={15} tone="ink-2" style={styles.dateLine}>
            {dayLineKo(defaultDate, today)}
          </AppText>
        )}
      </Field>

      <AppText size={14} tone="muted">
        {auth.authenticated
          ? "로그인한 상태라 AI가 예상해요"
          : auth.serverConfigured
            ? "지금은 지난 기록과 평균값으로 예상해요. 로그인하면 AI가 예상해요"
            : "지난 기록과 평균값으로 예상해요"}
      </AppText>
    </FormScreen>
  );
}

function PredictedEvent({
  response,
  draft,
  error,
  onChange,
  onBack,
  onSave,
}: {
  response: PredictResponse;
  draft: EventDraft;
  error: string | null;
  onChange: (patch: Partial<EventDraft>) => void;
  onBack: () => void;
  onSave: () => void;
}) {
  const { data, today, fixedExpenses, savedGoals, monthlyBudgets, dailyBaseline } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const reduceMotion = useReduceMotion();

  const settled = useSettled(draft, SETTLE_MS);
  const valid = datesValid(settled);
  const month = monthKey(valid ? settled.startDate : today);

  const { before, after } = useMemo(() => {
    const options = { fixedExpenses, adjustments: savedGoals[month], monthlyBudgets, dailyBaseline };
    const extraEvent: EventPrediction | null = valid ? { ...response.prediction, ...cleanDraft(settled) } : null;
    const without = computeMonthForecast(data, month, today, options);
    const withEvent = computeMonthForecast(data, month, today, { ...options, extraEvent });
    return {
      before: buildMonthBox(data, without, today, { fixedExpenses }),
      after: buildMonthBox(data, withEvent, today, { fixedExpenses, extraEvent }),
    };
  }, [dailyBaseline, data, fixedExpenses, month, monthlyBudgets, response.prediction, savedGoals, settled, today, valid]);

  const impact = eventImpact(before, after, month);
  const total = draft.items.reduce((sum, item) => sum + item.amount, 0);
  const over = after.balance < 0;
  const source = response.notice ?? (response.source === "ai" ? "AI가 예상했어요" : null);

  return (
    <View style={[styles.flex, { backgroundColor: colors.page }]}>
      <FormScreen
        style={{ marginTop: insets.top }}
        contentContainerStyle={styles.result}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.head}>
          <View style={styles.headLine}>
            <AppText weight="medium" size={16} tone="ink-2">
              {!datesValid(draft)
                ? "날짜를 확인해 주세요"
                : draft.startDate === draft.endDate
                  ? dayLineKo(draft.startDate, today)
                  : formatRangeKo(draft.startDate, draft.endDate)}
            </AppText>
            <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button">
              <AppText weight="bold" size={15} tone="primary">
                다시 적기
              </AppText>
            </Pressable>
          </View>
          <AppText weight="bold" size={28} style={styles.title}>
            {draft.title || "제목 없는 일정"}
          </AppText>
          <AppText size={15} tone="muted">
            {[EVENT_TYPE_LABEL[draft.eventType], draft.location].filter(Boolean).join(", ")}
          </AppText>
        </View>

        <View style={styles.hero}>
          <ObjectImage object={objectForEvent(draft.title, draft.eventType, draft.items)} size={132} />
          <View style={styles.flex}>
            <DisplayText size={34}>{formatWon(total)}</DisplayText>
            <AppText weight="medium" size={16} tone="ink-2">
              들 것 같아요
            </AppText>
          </View>
        </View>

        <View style={[styles.impact, over && styles.impactOver]} accessibilityLiveRegion="polite">
          <AppText weight="bold" size={16}>
            {impact.lead}
          </AppText>
          <DisplayText size={34} tone={over ? "critical" : "ink"}>
            {impact.main}
          </DisplayText>
          <AppText weight="medium" size={16} tone="ink-2">
            {impact.detail}
          </AppText>
        </View>

        <DashedLine color={over ? colors.critical : colors["ink-2"]} />
        <EventDropBox
          before={before}
          after={after}
          active={focused}
          reduceMotion={reduceMotion}
          label={`${impact.lead} ${impact.main}. ${impact.detail}`}
          style={styles.box}
        />

        <View style={styles.fields}>
          <View>
            <AppText weight="bold" size={18}>
              예상이 다르면 고쳐 주세요
            </AppText>
            {response.prediction.reasons.map((reason) => (
              <AppText key={reason} size={15} tone="ink-2" style={styles.reason}>
                {reason}
              </AppText>
            ))}
            {source && (
              <AppText size={14} tone="muted" style={styles.reason}>
                {source}
              </AppText>
            )}
          </View>
          <EventItemFields draft={draft} onChange={onChange} />
          <EventInfoFields draft={draft} onChange={onChange} />
        </View>
      </FormScreen>

      {error && (
        <AppText weight="medium" size={15} tone="critical" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </AppText>
      )}
      <Pressable
        onPress={onSave}
        accessibilityRole="button"
        style={({ pressed }) => [styles.bar, { backgroundColor: colors["primary-fill"], opacity: pressed ? 0.85 : 1 }]}
      >
        <AppText weight="bold" size={17} tone="on-primary">
          이 일정 넣기
        </AppText>
      </Pressable>
    </View>
  );
}

function DateStep({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: "chevron-back" | "chevron-forward";
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.step, { backgroundColor: colors["surface-2"] }]}
    >
      <Ionicons name={icon} size={18} color={colors.ink} />
    </Pressable>
  );
}

function datesValid({ startDate, endDate }: EventDraft): boolean {
  return isSupportedDate(startDate) && isSupportedDate(endDate) && endDate >= startDate;
}

/** 값이 바뀌다 멈추고 ms가 지난 뒤의 값 */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [ms, value]);
  return settled;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  title: { lineHeight: 36 },
  ask: { paddingHorizontal: 22, paddingBottom: 32, gap: 14 },
  askTitle: { gap: 4, marginBottom: 4 },
  textarea: { minHeight: 96, textAlignVertical: "top", fontSize: 18, lineHeight: 26 },
  examples: { marginTop: 18, gap: 12 },
  example: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 48 },
  dateRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dateInput: { flex: 1, textAlign: "center" },
  dateLine: { textAlign: "center" },
  step: { width: 48, height: 48, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  result: { paddingTop: 14, paddingBottom: 28 },
  head: { paddingHorizontal: 22, gap: 3 },
  headLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hero: { flexDirection: "row", alignItems: "center", gap: 18, paddingHorizontal: 22, paddingVertical: 16 },
  impact: { paddingHorizontal: 22, paddingBottom: 14, gap: 1, zIndex: 1 },
  // 예산을 넘긴 물건이 선 위로 올라와도 글을 가리지 않게 자리를 비워 둔다
  impactOver: { paddingBottom: 38 },
  box: { height: 280 },
  fields: { paddingHorizontal: 22, paddingTop: 26, gap: 14 },
  reason: { marginTop: 5, lineHeight: 22 },
  error: { paddingHorizontal: 22, paddingVertical: 10 },
  bar: { minHeight: 52, alignItems: "center", justifyContent: "center", paddingVertical: 13 },
});

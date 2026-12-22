// 일정 상세: 이 일정에 들 돈과 실제로 쓴 돈을 물건으로 보여 주고, 아래에서 고친다.
import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { addDays, dayLineKo, formatDateKo, formatRangeKo, isSupportedDate } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { tangibleLabel } from "@planny/core/home-summary";
import { objectForEvent, objectForSpend } from "@planny/core/month-box";
import {
  CATEGORIES,
  EVENT_TYPES,
  type CalendarEvent,
  type Category,
  type EventType,
  type PredictedItem,
  type Transaction,
} from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ObjectImage } from "@/box/ObjectImage";
import { ObjectRow } from "@/box/ObjectRow";
import { AppText } from "@/components/AppText";
import { DisplayText } from "@/components/DisplayText";
import { ExpenseEditorModal, type ExpenseDraft } from "@/components/ExpenseEditorModal";
import { Chip, Field, Input, WideButton } from "@/components/form";
import { useAppTheme } from "@/theme/ThemeProvider";

const MAX_AMOUNT = 100_000_000;
/** 이 무렵에 쓴 돈은 먼저 이만큼만 보여 준다 */
const CANDIDATES = 4;

/** 일정 날짜 안이면 0, 앞뒤로 벗어났으면 1. 그날 쓴 돈을 먼저 보여 주려고 쓴다 */
function outside(date: string, event: CalendarEvent): number {
  return date >= event.startDate && date <= event.endDate ? 0 : 1;
}

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { findEvent } = useAppData();
  const { colors } = useAppTheme();
  const router = useRouter();

  const event = findEvent(id);

  if (!event) {
    return (
      <View style={[styles.missing, { backgroundColor: colors.page }]}>
        <AppText weight="bold" size={20}>
          찾으시는 일정이 없어요
        </AppText>
        <AppText size={16} tone="ink-2" style={styles.missingText}>
          지운 일정이거나 주소가 잘못됐을 수 있어요
        </AppText>
        <WideButton label="상자로 돌아가기" onPress={() => router.replace("/(tabs)")} />
      </View>
    );
  }

  // 저장이 끝나 event.id가 바뀌어도 입력 중인 내용이 지워지지 않게 주소의 id를 key로 쓴다
  return <EventDetailEditor key={id} event={event} />;
}

function EventDetailEditor({ event }: { event: CalendarEvent }) {
  const { data, today, updateEvent, removeEvent, addTransaction, updateTransaction, removeTransaction } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [title, setTitle] = useState(event.title);
  const [startDate, setStartDate] = useState(event.startDate);
  const [endDate, setEndDate] = useState(event.endDate);
  const [eventType, setEventType] = useState<EventType>(event.eventType);
  const [location, setLocation] = useState(event.location ?? "");
  const [items, setItems] = useState<PredictedItem[]>(() =>
    event.prediction ? event.prediction.items.map((item) => ({ ...item })) : [],
  );
  const [editing, setEditing] = useState(false);
  const [allCandidates, setAllCandidates] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [expenseModalVisible, setExpenseModalVisible] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const linkedTxs = useMemo(
    () =>
      data.transactions
        .filter((t) => t.eventId === event.id)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [data.transactions, event.id],
  );

  // 일정 전후 2일 안의 연결되지 않은 지출을 후보로 보여준다 (웹 EventDetailScreen.tsx와 동일)
  const candidateTxs = useMemo(() => {
    const windowFrom = addDays(event.startDate, -2);
    const windowTo = addDays(event.endDate, 2);
    return data.transactions
      .filter((t) => !t.eventId && t.date >= windowFrom && t.date <= windowTo)
      .sort((a, b) => outside(a.date, event) - outside(b.date, event) || a.date.localeCompare(b.date));
  }, [data.transactions, event]);
  const shownCandidates = allCandidates ? candidateTxs : candidateTxs.slice(0, CANDIDATES);

  // 위쪽 그림과 금액은 저장된 값으로 보여 준다. 고치는 중인 값은 아래 칸에서만 바뀐다
  const predictedItems = event.prediction?.items ?? [];
  const predictedTotal = predictedItems.reduce((sum, item) => sum + item.amount, 0);
  const actualTotal = linkedTxs.reduce((sum, t) => sum + t.amount, 0);
  const past = event.endDate < today;
  const cost = costText(predictedTotal, actualTotal, past);
  const tips = past ? [] : (event.prediction?.savingTips ?? []).filter((tip) => tip.amount > 0);
  const draftTotal = items.reduce((sum, item) => sum + item.amount, 0);

  const dateValid = isSupportedDate(startDate) && isSupportedDate(endDate) && endDate >= startDate;
  const canSave = title.trim().length > 0 && dateValid;

  const updateItem = (index: number, patch: Partial<PredictedItem>) => {
    setSavedMessage(null);
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const addItem = () => {
    setSavedMessage(null);
    setItems((prev) => [...prev, { category: "meal", label: "새 항목", amount: 0 }]);
  };

  const removeItem = (index: number) => {
    setSavedMessage(null);
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = () => {
    if (!canSave) return;
    const cleanTitle = title.trim().slice(0, 200);
    const cleanLocation = location.trim() ? location.trim().slice(0, 100) : null;
    const cleanItems = items
      .filter((item) => item.label.trim().length > 0)
      .map((item) => ({
        category: item.category,
        label: item.label.trim().slice(0, 60),
        amount: Math.max(0, Math.min(Math.round(item.amount), MAX_AMOUNT)),
      }));

    const nextPrediction =
      event.prediction || cleanItems.length > 0
        ? {
            title: cleanTitle,
            startDate,
            endDate,
            eventType,
            location: cleanLocation,
            people: event.people ?? [],
            items: cleanItems,
            reasons: event.prediction?.reasons ?? [],
            savingTips: event.prediction?.savingTips ?? [],
          }
        : null;

    updateEvent(event.id, {
      title: cleanTitle,
      startDate,
      endDate,
      eventType,
      location: cleanLocation,
      prediction: nextPrediction,
    });
    setSavedMessage("바꾼 내용을 저장했어요");
  };

  const handleDeleteEvent = () => {
    Alert.alert(
      "이 일정을 지울까요?",
      "쓴 돈 기록은 지워지지 않고, 이 일정과의 연결만 끊어져요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "지우기",
          style: "destructive",
          onPress: () => {
            removeEvent(event.id);
            router.back();
          },
        },
      ],
    );
  };

  const handleSaveExpense = (draft: ExpenseDraft) => {
    if (editingTx) {
      updateTransaction(editingTx.id, draft);
    } else {
      addTransaction({ ...draft, eventId: event.id });
    }
    setEditingTx(null);
  };

  const openExpense = (transaction: Transaction | null) => {
    setEditingTx(transaction);
    setExpenseModalVisible(true);
  };

  return (
    <>
      <KeyboardAvoidingView style={[styles.container, { backgroundColor: colors.page }]} behavior="padding">
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 28 }}>
          <View style={styles.top}>
            <AppText weight="medium" size={16} tone="ink-2">
              {event.startDate === event.endDate
                ? dayLineKo(event.startDate, today)
                : formatRangeKo(event.startDate, event.endDate)}
            </AppText>
            <AppText weight="bold" size={28} style={styles.title}>
              {event.title}
            </AppText>
            <AppText size={15} tone="muted">
              {[EVENT_TYPE_LABEL[event.eventType], event.location].filter(Boolean).join(", ")}
            </AppText>
          </View>

          <View style={[styles.panel, { backgroundColor: colors["surface-2"] }]}>
            <View style={styles.heroBack}>
              <View style={[styles.heroTop, { backgroundColor: colors.page }]} />
              <ObjectImage
                object={objectForEvent(event.title, event.eventType, predictedItems)}
                size={176}
                square={false}
              />
            </View>

            <View style={styles.block}>
              <DisplayText size={32}>{cost.main}</DisplayText>
              {cost.detail !== "" && (
                <AppText weight="medium" size={16} tone="ink-2">
                  {cost.detail}
                </AppText>
              )}
            </View>

            {actualTotal === 0 && predictedItems.length > 0 && (
              <ObjectRow
                items={predictedItems.map((item, i) => ({
                  key: `${i}_${item.label}`,
                  object: objectForSpend(item.category, item.label),
                  label: item.label,
                  amount: item.amount,
                }))}
              />
            )}
            {linkedTxs.length > 0 && (
              <ObjectRow
                items={linkedTxs.map((tx) => ({
                  key: tx.id,
                  object: objectForSpend(tx.category, tx.merchant),
                  label: tx.merchant,
                  amount: tx.amount,
                  hint: "눌러서 고쳐요",
                  onPress: () => openExpense(tx),
                }))}
              />
            )}

            {actualTotal === 0 && tips.length > 0 && (
              <View style={styles.block}>
                {tips.map((tip) => (
                  <AppText key={tip.label} size={15} tone="ink-2" style={styles.tip}>
                    {tip.label}{" "}
                    <AppText weight="bold" size={15}>
                      {formatWon(tip.amount)} 아껴요
                    </AppText>
                  </AppText>
                ))}
              </View>
            )}

            <WideButton label="이 일정에 쓴 돈 적기" onPress={() => openExpense(null)} style={styles.inset} />
          </View>

          {(linkedTxs.length > 0 || candidateTxs.length > 0) && (
            <View style={styles.section}>
              {linkedTxs.length > 0 && (
                <>
                  <AppText weight="bold" size={18}>
                    이 일정에 쓴 돈
                  </AppText>
                  {linkedTxs.map((tx) => (
                    <SpendRow
                      key={tx.id}
                      transaction={tx}
                      action="빼기"
                      onPress={() => openExpense(tx)}
                      onAction={() => updateTransaction(tx.id, { eventId: undefined })}
                    />
                  ))}
                </>
              )}
              {candidateTxs.length > 0 && (
                <>
                  <AppText weight="bold" size={18} style={linkedTxs.length > 0 && styles.nextTitle}>
                    이 무렵에 쓴 돈
                  </AppText>
                  <AppText size={15} tone="ink-2" style={styles.sectionNote}>
                    이 일정에 쓴 돈이면 넣어 주세요
                  </AppText>
                  {shownCandidates.map((tx) => (
                    <SpendRow
                      key={tx.id}
                      transaction={tx}
                      action="넣기"
                      onAction={() => updateTransaction(tx.id, { eventId: event.id })}
                    />
                  ))}
                  {shownCandidates.length < candidateTxs.length && (
                    <WideButton
                      label={`${candidateTxs.length - shownCandidates.length}개 더 보기`}
                      kind="sub"
                      onPress={() => setAllCandidates(true)}
                    />
                  )}
                </>
              )}
            </View>
          )}

          <View style={styles.section}>
            <View style={styles.editRow}>
              <WideButton
                label={editing ? "접기" : "일정 고치기"}
                kind="sub"
                onPress={() => {
                  setSavedMessage(null);
                  setEditing((prev) => !prev);
                }}
                style={styles.flex}
              />
              <WideButton label="지우기" kind="sub" onPress={handleDeleteEvent} style={styles.flex} />
            </View>

            {editing && (
              <>
                <Field label="제목">
                  <Input
                    value={title}
                    onChangeText={(v) => {
                      setSavedMessage(null);
                      setTitle(v);
                    }}
                  />
                </Field>

                <View style={styles.editRow}>
                  <Field label="시작하는 날" style={styles.flex}>
                    <Input
                      value={startDate}
                      onChangeText={(v) => {
                        setSavedMessage(null);
                        setStartDate(v);
                      }}
                      autoCapitalize="none"
                    />
                  </Field>
                  <Field label="끝나는 날" style={styles.flex}>
                    <Input
                      value={endDate}
                      onChangeText={(v) => {
                        setSavedMessage(null);
                        setEndDate(v);
                      }}
                      autoCapitalize="none"
                    />
                  </Field>
                </View>

                <Field label="장소 (선택)">
                  <Input
                    value={location}
                    onChangeText={(v) => {
                      setSavedMessage(null);
                      setLocation(v);
                    }}
                    placeholder="예: 성수동"
                  />
                </Field>

                <Field label="일정 종류">
                  <View style={styles.chips}>
                    {EVENT_TYPES.map((type) => (
                      <Chip
                        key={type}
                        label={EVENT_TYPE_LABEL[type]}
                        active={eventType === type}
                        onPress={() => {
                          setSavedMessage(null);
                          setEventType(type);
                        }}
                      />
                    ))}
                  </View>
                </Field>

                <View style={styles.itemsTitle}>
                  <AppText weight="medium" size={14} tone="ink-2">
                    예상 항목, 모두 {formatWon(draftTotal)}
                  </AppText>
                  <Pressable onPress={addItem} hitSlop={10} accessibilityRole="button">
                    <AppText weight="bold" size={15} tone="primary">
                      항목 더하기
                    </AppText>
                  </Pressable>
                </View>

                {items.map((item, idx) => (
                  <PredictedItemFields
                    key={idx}
                    item={item}
                    onChange={(patch) => updateItem(idx, patch)}
                    onRemove={() => removeItem(idx)}
                  />
                ))}

                {!dateValid && (
                  <AppText size={15} tone="critical">
                    날짜는 2026-12-26처럼 적고, 끝나는 날은 시작하는 날보다 빠를 수 없어요
                  </AppText>
                )}
                <WideButton label="바꾼 내용 저장" disabled={!canSave} onPress={handleSave} />
                {savedMessage && (
                  <AppText weight="medium" size={15} tone="good" accessibilityLiveRegion="polite">
                    {savedMessage}
                  </AppText>
                )}
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <ExpenseEditorModal
        visible={expenseModalVisible}
        defaultDate={event.startDate}
        defaultEventId={event.id}
        editing={editingTx}
        onClose={() => {
          setExpenseModalVisible(false);
          setEditingTx(null);
        }}
        onSave={handleSaveExpense}
        onDelete={removeTransaction}
      />
    </>
  );
}

/** 이 일정의 금액. 실제로 쓴 돈이 있으면 예상과 견준다 */
function costText(predicted: number, actual: number, past: boolean): { main: string; detail: string } {
  if (actual > 0) {
    const diff = actual - predicted;
    const detail =
      predicted === 0
        ? ""
        : diff === 0
          ? "예상과 똑같이 썼어요"
          : `예상보다 ${formatWon(Math.abs(diff))} ${diff > 0 ? "더" : "덜"} 썼어요 (${tangibleLabel(Math.abs(diff))} 값)`;
    return { main: `${formatWon(actual)} 썼어요`, detail };
  }
  const main = predicted === 0 ? "예상 금액이 없어요" : `${formatWon(predicted)} 들 것 같아요`;
  return past
    ? { main: "쓴 돈을 적어 주세요", detail: predicted > 0 ? `${formatWon(predicted)} 들 것으로 예상했어요` : "" }
    : { main, detail: "" };
}

function SpendRow({
  transaction,
  action,
  onPress,
  onAction,
}: {
  transaction: Transaction;
  action: string;
  onPress?: () => void;
  onAction: () => void;
}) {
  return (
    <View style={styles.spendRow}>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? "button" : "text"}
        style={styles.spendInfo}
      >
        <ObjectImage object={objectForSpend(transaction.category, transaction.merchant)} size={40} />
        <View style={styles.flex}>
          <AppText weight="medium" size={16} numberOfLines={1}>
            {transaction.merchant}
          </AppText>
          <AppText size={14} tone="muted">
            {formatDateKo(transaction.date)}
          </AppText>
        </View>
        <AppText weight="bold" size={16}>
          {formatWon(transaction.amount)}
        </AppText>
      </Pressable>
      <Pressable
        onPress={onAction}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`${transaction.merchant} ${action}`}
      >
        <AppText weight="bold" size={15} tone="primary">
          {action}
        </AppText>
      </Pressable>
    </View>
  );
}

function PredictedItemFields({
  item,
  onChange,
  onRemove,
}: {
  item: PredictedItem;
  onChange: (patch: Partial<PredictedItem>) => void;
  onRemove: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.itemBox, { backgroundColor: colors["surface-2"] }]}>
      <View style={styles.itemRow}>
        <ObjectImage object={objectForSpend(item.category, item.label)} size={40} />
        <Input raised value={item.label} onChangeText={(label) => onChange({ label })} style={styles.itemLabel} />
        <Input
          raised
          value={String(item.amount)}
          onChangeText={(v) => onChange({ amount: Number(v.replace(/[^0-9]/g, "")) || 0 })}
          keyboardType="number-pad"
          accessibilityLabel={`${item.label} 금액`}
          style={styles.itemAmount}
        />
        <Pressable onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`${item.label} 빼기`}>
          <Ionicons name="close" size={20} color={colors["ink-2"]} />
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.itemChips}>
        {CATEGORIES.map((category: Category) => (
          <Chip
            key={category}
            raised
            label={CATEGORY_LABEL[category]}
            active={item.category === category}
            onPress={() => onChange({ category })}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  missing: { flex: 1, justifyContent: "center", paddingHorizontal: 22, gap: 6 },
  missingText: { marginBottom: 16 },
  top: { paddingHorizontal: 22, paddingTop: 4, paddingBottom: 18, gap: 3 },
  title: { lineHeight: 36 },
  // 큰 그림이 두 바탕의 경계에 걸치게 놓는다
  panel: { paddingBottom: 24, gap: 18 },
  heroBack: { alignItems: "center" },
  heroTop: { position: "absolute", left: 0, right: 0, top: 0, bottom: 26 },
  block: { paddingHorizontal: 22, gap: 2 },
  tip: { lineHeight: 23 },
  inset: { marginHorizontal: 22 },
  section: { paddingHorizontal: 22, paddingTop: 26, gap: 14 },
  sectionNote: { marginTop: -10 },
  nextTitle: { marginTop: 14 },
  spendRow: { flexDirection: "row", alignItems: "center", gap: 16 },
  spendInfo: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  editRow: { flexDirection: "row", gap: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  itemsTitle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  itemBox: { borderRadius: 10, paddingVertical: 12, gap: 10 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  itemLabel: { flex: 1.2 },
  itemAmount: { flex: 1, textAlign: "right" },
  itemChips: { gap: 6, paddingHorizontal: 12 },
});

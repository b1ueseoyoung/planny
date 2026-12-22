import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { addDays, formatDateKo, formatRangeKo, isSupportedDate } from "@planny/core/date";
import { formatSignedWon, formatWon } from "@planny/core/format";
import { tangibleLabel } from "@planny/core/home-summary";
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
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { AppText } from "@/components/AppText";
import { ExpenseEditorModal, type ExpenseDraft } from "@/components/ExpenseEditorModal";
import { useAppTheme } from "@/theme/ThemeProvider";
import { FONTS } from "@/theme/typography";

const MAX_AMOUNT = 100_000_000;

export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { findEvent } = useAppData();
  const { colors } = useAppTheme();
  const router = useRouter();

  const event = findEvent(id);

  if (!event) {
    return (
      <View style={[styles.missingContainer, { backgroundColor: colors.page }]}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <AppText weight="bold" size={16}>
            찾으시는 일정이 없어요
          </AppText>
          <AppText size={13} tone="muted">
            삭제되었거나 주소가 잘못되었을 수 있어요.
          </AppText>
          <Pressable
            onPress={() => router.replace("/(tabs)")}
            style={[styles.primaryButton, { backgroundColor: colors["primary-fill"] }]}
          >
            <AppText weight="semibold" size={14} tone="on-primary">
              홈으로 돌아가기
            </AppText>
          </Pressable>
        </View>
      </View>
    );
  }

  // 저장이 끝나 event.id가 바뀌어도 입력 중인 내용이 지워지지 않게 주소의 id를 key로 쓴다
  return <EventDetailEditor key={id} event={event} />;
}

function EventDetailEditor({ event }: { event: CalendarEvent }) {
  const { data, updateEvent, removeEvent, addTransaction, updateTransaction, removeTransaction } = useAppData();
  const { colors } = useAppTheme();
  const router = useRouter();

  const [title, setTitle] = useState(event.title);
  const [startDate, setStartDate] = useState(event.startDate);
  const [endDate, setEndDate] = useState(event.endDate);
  const [eventType, setEventType] = useState<EventType>(event.eventType);
  const [location, setLocation] = useState(event.location ?? "");
  const [items, setItems] = useState<PredictedItem[]>(() =>
    event.prediction ? event.prediction.items.map((item) => ({ ...item })) : [],
  );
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
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [data.transactions, event.endDate, event.startDate]);

  const predictedTotal = items.reduce((sum, item) => sum + item.amount, 0);
  const actualTotal = linkedTxs.reduce((sum, t) => sum + t.amount, 0);
  const diff = actualTotal - predictedTotal;
  const compareRatio = predictedTotal > 0 ? Math.min(1, actualTotal / predictedTotal) : actualTotal > 0 ? 1 : 0;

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
    setSavedMessage("일정 변경 내용을 저장했어요.");
  };

  const handleDeleteEvent = () => {
    Alert.alert(
      "일정 삭제",
      "이 일정을 삭제할까요? 연결된 실제 지출 기록은 지워지지 않고 연결만 해제돼요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "삭제",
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

  return (
    <>
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.page }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          {/* 예상 vs 실제 비교 카드 */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <View style={styles.topRow}>
              <View style={styles.titleBlock}>
                <AppText weight="bold" size={19}>
                  {event.title}
                </AppText>
                <AppText size={12} tone="muted">
                  {formatRangeKo(event.startDate, event.endDate)} · {EVENT_TYPE_LABEL[event.eventType]}
                </AppText>
              </View>
            </View>

            <View style={styles.compareRow}>
              <View style={[styles.compareBox, { backgroundColor: colors["surface-2"] }]}>
                <AppText size={12} tone="muted">
                  예상 지출
                </AppText>
                <AppText weight="bold" size={18} tone="primary">
                  {formatWon(predictedTotal)}
                </AppText>
              </View>
              <View style={[styles.compareBox, { backgroundColor: colors["surface-2"] }]}>
                <AppText size={12} tone="muted">
                  실제 지출 ({linkedTxs.length}건)
                </AppText>
                <AppText weight="bold" size={18}>
                  {formatWon(actualTotal)}
                </AppText>
              </View>
            </View>

            {predictedTotal > 0 && actualTotal > 0 && (
              <View style={styles.diffBlock}>
                <View style={[styles.track, { backgroundColor: colors["surface-2"] }]}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${Math.round(compareRatio * 100)}%`,
                        backgroundColor: diff > 0 ? colors.critical : colors.good,
                      },
                    ]}
                  />
                </View>
                <AppText size={13} tone={diff > 0 ? "critical" : "good"}>
                  예상보다{" "}
                  <AppText weight="bold" size={13} tone={diff > 0 ? "critical" : "good"}>
                    {formatSignedWon(diff)}
                  </AppText>{" "}
                  ({diff > 0 ? `${tangibleLabel(diff)}만큼 더 썼어요` : diff < 0 ? `${tangibleLabel(-diff)}만큼 아꼈어요` : "딱 맞췄어요"})
                </AppText>
              </View>
            )}
          </View>

          {/* 연결된 실제 지출 & 후보 연결 */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <View style={styles.topRow}>
              <AppText weight="semibold" size={15}>
                실제 지출 기록
              </AppText>
              <Pressable
                onPress={() => {
                  setEditingTx(null);
                  setExpenseModalVisible(true);
                }}
                style={[styles.smallBtn, { backgroundColor: colors["primary-fill"] }]}
              >
                <AppText weight="semibold" size={12} tone="on-primary">
                  + 지출 기록
                </AppText>
              </Pressable>
            </View>

            {linkedTxs.length === 0 ? (
              <AppText size={13} tone="muted">
                아직 이 일정에 연결된 실제 지출이 없어요.
              </AppText>
            ) : (
              <View style={styles.list}>
                {linkedTxs.map((tx) => (
                  <View
                    key={tx.id}
                    style={[styles.txRow, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
                  >
                    <Pressable
                      style={styles.txInfo}
                      onPress={() => {
                        setEditingTx(tx);
                        setExpenseModalVisible(true);
                      }}
                    >
                      <AppText weight="medium" size={14}>
                        {tx.merchant}
                      </AppText>
                      <AppText size={11} tone="muted">
                        {formatDateKo(tx.date)} · {CATEGORY_LABEL[tx.category]}
                      </AppText>
                    </Pressable>
                    <AppText weight="semibold" size={14}>
                      {formatWon(tx.amount)}
                    </AppText>
                    <Pressable
                      onPress={() => updateTransaction(tx.id, { eventId: undefined })}
                      hitSlop={8}
                    >
                      <Ionicons name="unlink-outline" size={17} color={colors.muted} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            {candidateTxs.length > 0 && (
              <View style={styles.candidateSection}>
                <AppText weight="medium" size={12} tone="muted">
                  이 무렵의 지출 바로 연결하기
                </AppText>
                {candidateTxs.map((tx) => (
                  <View
                    key={tx.id}
                    style={[styles.txRow, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
                  >
                    <View style={styles.txInfo}>
                      <AppText size={13}>{tx.merchant}</AppText>
                      <AppText size={11} tone="muted">
                        {formatDateKo(tx.date)} · {formatWon(tx.amount)}
                      </AppText>
                    </View>
                    <Pressable
                      onPress={() => updateTransaction(tx.id, { eventId: event.id })}
                      style={[styles.linkBtn, { backgroundColor: colors["primary-soft"] }]}
                    >
                      <AppText weight="semibold" size={12} tone="primary">
                        연결
                      </AppText>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* 일정 수정 폼 */}
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <AppText weight="semibold" size={15}>
              일정 · 예상 항목 수정
            </AppText>

            <View style={styles.field}>
              <AppText size={12} tone="muted">
                제목
              </AppText>
              <TextInput
                value={title}
                onChangeText={(v) => {
                  setSavedMessage(null);
                  setTitle(v);
                }}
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
                  value={startDate}
                  onChangeText={(v) => {
                    setSavedMessage(null);
                    setStartDate(v);
                  }}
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
                  value={endDate}
                  onChangeText={(v) => {
                    setSavedMessage(null);
                    setEndDate(v);
                  }}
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
                value={location}
                onChangeText={(v) => {
                  setSavedMessage(null);
                  setLocation(v);
                }}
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
                {EVENT_TYPES.map((type) => {
                  const active = eventType === type;
                  return (
                    <Pressable
                      key={type}
                      onPress={() => {
                        setSavedMessage(null);
                        setEventType(type);
                      }}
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

            <View style={styles.topRow}>
              <AppText weight="medium" size={13} tone="ink-2">
                예상 항목 ({items.length})
              </AppText>
              <Pressable onPress={addItem}>
                <AppText weight="semibold" size={12} tone="primary">
                  + 항목 추가
                </AppText>
              </Pressable>
            </View>

            {items.map((item, idx) => (
              <View
                key={idx}
                style={[styles.itemBox, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
              >
                <View style={styles.itemRow}>
                  <TextInput
                    value={item.label}
                    onChangeText={(label) => updateItem(idx, { label })}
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

            {!dateValid && (
              <AppText size={12} tone="critical">
                날짜는 YYYY-MM-DD 형식이고 종료일이 시작일보다 빠를 수 없어요.
              </AppText>
            )}
            {savedMessage && (
              <AppText size={13} tone="good">
                {savedMessage}
              </AppText>
            )}

            <View style={styles.actionRow}>
              <Pressable
                onPress={handleDeleteEvent}
                style={[styles.deleteBtn, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}
              >
                <AppText weight="semibold" size={14} tone="critical">
                  삭제
                </AppText>
              </Pressable>
              <Pressable
                disabled={!canSave}
                onPress={handleSave}
                style={[
                  styles.saveBtn,
                  { backgroundColor: canSave ? colors["primary-fill"] : colors["surface-2"] },
                ]}
              >
                <AppText weight="semibold" size={15} tone={canSave ? "on-primary" : "muted"}>
                  변경 저장
                </AppText>
              </Pressable>
            </View>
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  missingContainer: {
    flex: 1,
    padding: 20,
  },
  content: {
    padding: 18,
    paddingBottom: 40,
    gap: 14,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  compareRow: {
    flexDirection: "row",
    gap: 10,
  },
  compareBox: {
    flex: 1,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  diffBlock: {
    gap: 6,
  },
  track: {
    height: 7,
    borderRadius: 999,
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    borderRadius: 999,
  },
  smallBtn: {
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  list: {
    gap: 8,
  },
  txRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  txInfo: {
    flex: 1,
    gap: 2,
  },
  candidateSection: {
    gap: 8,
    marginTop: 4,
  },
  linkBtn: {
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  field: {
    gap: 6,
  },
  twoCol: {
    flexDirection: "row",
    gap: 10,
  },
  half: {
    flex: 1,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: FONTS.regular,
    fontSize: 14,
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
  actionRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  deleteBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 13,
    alignItems: "center",
  },
  saveBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
  },
  primaryButton: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
  },
});

// 쓴 돈을 적고 고치고 지우는 창. 홈, 하루 보기, 일정 상세가 함께 쓴다.
// 새 지출을 적을 때는 '직접 적기'와 '문자 붙여넣기'를 한 창에서 전환할 수 있다.
import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { dayLineKo, isSupportedDate } from "@planny/core/date";
import type { ParsedExpenseItem } from "@planny/core/expense-paste";
import { formatWon } from "@planny/core/format";
import { objectForSpend } from "@planny/core/month-box";
import { CATEGORIES, type Category, type ISODate, type Transaction } from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useState } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ObjectImage } from "@/box/ObjectImage";
import { AmountInput } from "@/components/AmountInput";
import { AppText } from "@/components/AppText";
import { DateStepper } from "@/components/DateStepper";
import { Field, Input, WideButton } from "@/components/form";
import { parseMobileExpenseText } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";
import { BOTTOM_INSET } from "@/theme/insets";

const MAX_AMOUNT = 100_000_000;
const MAX_PASTE_LENGTH = 4000;

type InputMode = "manual" | "paste";

export interface ExpenseDraft {
  date: ISODate;
  merchant: string;
  amount: number;
  category: Category;
  eventId?: string;
}

export interface ExpenseEditorModalProps {
  visible: boolean;
  defaultDate: ISODate;
  defaultEventId?: string;
  editing?: Transaction | null;
  onClose: () => void;
  onSave: (draft: ExpenseDraft) => void;
  onDelete?: (id: string) => void;
}

export function ExpenseEditorModal(props: ExpenseEditorModalProps) {
  const { visible, defaultDate, editing = null, onClose } = props;
  const formKey = editing ? `edit-${editing.id}` : `new-${defaultDate}`;

  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      {visible ? <ExpenseEditorForm key={formKey} {...props} /> : null}
    </Modal>
  );
}

function ExpenseEditorForm({
  defaultDate,
  defaultEventId,
  editing = null,
  onClose,
  onSave,
  onDelete,
}: ExpenseEditorModalProps) {
  const { data, today, auth } = useAppData();
  const { colors } = useAppTheme();

  const [mode, setMode] = useState<InputMode>("manual");
  const [date, setDate] = useState<ISODate>(() => (editing ? editing.date : defaultDate));
  const [merchant, setMerchant] = useState(() => (editing ? editing.merchant : ""));
  const [amountText, setAmountText] = useState(() => (editing ? String(editing.amount) : ""));
  const [category, setCategory] = useState<Category>(() => (editing ? editing.category : "meal"));
  const [linkedEventId, setLinkedEventId] = useState<string | undefined>(() =>
    editing ? editing.eventId : defaultEventId,
  );
  const [error, setError] = useState<string | null>(null);

  const [pasteText, setPasteText] = useState("");
  const [pasteLoading, setPasteLoading] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [parsedItems, setParsedItems] = useState<ParsedExpenseItem[]>([]);
  const [excludedIdx, setExcludedIdx] = useState<Record<number, boolean>>({});

  const selectedParsed = parsedItems.filter((_, idx) => !excludedIdx[idx]);

  const handleSave = () => {
    const cleanMerchant = merchant.trim();
    const amount = Number(amountText) || 0;
    if (amount <= 0) {
      setError("얼마 썼는지 적어 주세요");
      return;
    }
    if (amount > MAX_AMOUNT) {
      setError("금액은 1억 원까지 적을 수 있어요");
      return;
    }
    if (!cleanMerchant) {
      setError("어디서 썼는지 적어 주세요");
      return;
    }
    if (!isSupportedDate(date)) {
      setError("날짜는 2026-12-26처럼 적어 주세요");
      return;
    }
    onSave({
      date,
      merchant: cleanMerchant.slice(0, 60),
      amount,
      category,
      eventId: editing ? editing.eventId : (linkedEventId ?? defaultEventId),
    });
    onClose();
  };

  const handleExtractPaste = async () => {
    const trimmed = pasteText.trim();
    if (!trimmed || pasteLoading) return;
    Keyboard.dismiss();
    setError(null);
    setPasteNotice(null);
    setPasteLoading(true);
    const res = await parseMobileExpenseText(
      { text: trimmed, defaultDate, events: data.events },
      auth.authenticated,
    );
    setPasteLoading(false);
    setParsedItems(res.items);
    setExcludedIdx({});

    if (res.items.length === 0) {
      setPasteNotice(
        res.skippedCancelled > 0
          ? `취소·환불 내역 ${res.skippedCancelled}건만 있어 건너뛰었어요`
          : "금액과 사용처를 찾지 못했어요. '직접 적기'로 기록해 보세요",
      );
      return;
    }

    const parts: string[] = [];
    if (res.source === "ai") parts.push(`AI가 ${res.items.length}건을 찾았어요`);
    else parts.push(`${res.items.length}건을 찾았어요`);
    if (res.skippedCancelled > 0) parts.push(`취소 ${res.skippedCancelled}건 제외`);
    setPasteNotice(parts.join(" · "));
  };

  const handleFillManualFromItem = (item: ParsedExpenseItem) => {
    setDate(isSupportedDate(item.date) ? item.date : defaultDate);
    setMerchant(item.merchant);
    setAmountText(String(Math.min(MAX_AMOUNT, Math.max(1, Math.round(item.amount)))));
    setCategory(item.category);
    setLinkedEventId(defaultEventId ?? item.eventId);
    setError(null);
    setMode("manual");
  };

  const handleSaveSelectedParsed = () => {
    if (selectedParsed.length === 0) return;
    for (const item of selectedParsed) {
      onSave({
        date: isSupportedDate(item.date) ? item.date : defaultDate,
        merchant: item.merchant.trim().slice(0, 60),
        amount: Math.min(MAX_AMOUNT, Math.max(1, Math.round(item.amount))),
        category: item.category,
        eventId: defaultEventId ?? item.eventId,
      });
    }
    onClose();
  };

  const toggleParsedItem = (index: number) => {
    setExcludedIdx((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  return (
    <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
      <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
        <View style={styles.header}>
          <AppText weight="bold" size={24} style={styles.title}>
            {editing ? "쓴 돈 고치기" : "얼마 썼어요?"}
          </AppText>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
            <AppText weight="bold" size={15} tone="primary">
              닫기
            </AppText>
          </Pressable>
        </View>

        {!editing && (
          <View style={[styles.modeSwitch, { backgroundColor: colors["surface-2"] }]}>
            <Pressable
              onPress={() => setMode("manual")}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === "manual" }}
              style={[styles.modeTab, mode === "manual" && { backgroundColor: colors.surface }]}
            >
              <AppText weight={mode === "manual" ? "bold" : "medium"} size={14} tone={mode === "manual" ? "ink" : "ink-2"}>
                직접 적기
              </AppText>
            </Pressable>
            <Pressable
              onPress={() => setMode("paste")}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === "paste" }}
              style={[styles.modeTab, mode === "paste" && { backgroundColor: colors.surface }]}
            >
              <AppText weight={mode === "paste" ? "bold" : "medium"} size={14} tone={mode === "paste" ? "ink" : "ink-2"}>
                문자 붙여넣기
              </AppText>
            </Pressable>
          </View>
        )}

        {mode === "manual" || editing ? (
          <>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.form}
            >
              <View style={styles.hero}>
                <ObjectImage object={objectForSpend(category, merchant)} size={92} />
                <AmountInput
                  value={amountText}
                  onChangeValue={(digits) => {
                    setError(null);
                    setAmountText(digits);
                  }}
                  accessibilityLabel="쓴 금액"
                  style={styles.flex}
                />
              </View>

              <Field label="어디서 썼어요?">
                <Input
                  value={merchant}
                  onChangeText={(text) => {
                    setError(null);
                    setMerchant(text);
                  }}
                  placeholder="예: 스타벅스, 성수 파스타"
                  accessibilityLabel="쓴 곳"
                  maxLength={60}
                />
              </Field>

              <Field label="무엇에 썼어요?">
                <View style={styles.categories}>
                  {CATEGORIES.map((item) => (
                    <CategoryChoice
                      key={item}
                      category={item}
                      active={category === item}
                      onPress={() => setCategory(item)}
                    />
                  ))}
                </View>
              </Field>

              <Field label={isSupportedDate(date) ? `언제 썼어요? ${dayLineKo(date, today)}` : "언제 썼어요?"}>
                <DateStepper
                  value={date}
                  onChange={(next) => {
                    setError(null);
                    setDate(next);
                  }}
                  label="쓴 날짜"
                />
              </Field>
            </ScrollView>

            {error && (
              <AppText weight="medium" size={15} tone="critical" accessibilityLiveRegion="polite">
                {error}
              </AppText>
            )}
            <View style={styles.buttons}>
              {editing && onDelete && (
                <WideButton
                  label="지우기"
                  kind="sub"
                  onPress={() => {
                    onDelete(editing.id);
                    onClose();
                  }}
                  style={styles.delete}
                />
              )}
              <WideButton label={editing ? "바꾼 내용 저장" : "상자에 넣기"} onPress={handleSave} style={styles.flex} />
            </View>
          </>
        ) : (
          <>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.form}
            >
              <Field label="카드 승인 문자나 결제 알림을 붙여넣어 주세요">
                <Input
                  value={pasteText}
                  onChangeText={(text) => {
                    setPasteText(text);
                    if (pasteNotice) setPasteNotice(null);
                  }}
                  placeholder={"예: [Web발신] 신한카드 승인\n12/23 15,800원 스타벅스 강남점"}
                  accessibilityLabel="결제 문자 입력"
                  multiline
                  maxLength={MAX_PASTE_LENGTH}
                  style={styles.pasteInput}
                />
                <AppText size={13} tone="muted">
                  취소·환불 문자는 자동으로 건너뛰고, 여러 건을 한 번에 붙여넣어도 돼요
                </AppText>
              </Field>

              <WideButton
                label={pasteLoading ? "문자에서 내역 찾는 중" : "문자에서 내역 찾기"}
                kind={parsedItems.length > 0 ? "sub" : "main"}
                disabled={pasteLoading || !pasteText.trim()}
                onPress={() => void handleExtractPaste()}
              />

              {pasteNotice && (
                <AppText
                  size={14}
                  tone={parsedItems.length > 0 ? "ink-2" : "muted"}
                  accessibilityLiveRegion="polite"
                >
                  {pasteNotice}
                </AppText>
              )}

              {parsedItems.length > 0 && (
                <View style={styles.parsedList}>
                  {parsedItems.map((item, idx) => {
                    const checked = !excludedIdx[idx];
                    return (
                      <Pressable
                        key={`${item.date}-${item.merchant}-${item.amount}-${idx}`}
                        onPress={() => toggleParsedItem(idx)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        style={[
                          styles.parsedRow,
                          {
                            backgroundColor: colors["surface-2"],
                            opacity: checked ? 1 : 0.45,
                          },
                        ]}
                      >
                        <Ionicons
                          name={checked ? "checkbox" : "square-outline"}
                          size={20}
                          color={checked ? colors["primary-fill"] : colors.muted}
                        />
                        <ObjectImage object={objectForSpend(item.category, item.merchant)} size={38} />
                        <View style={styles.parsedInfo}>
                          <AppText weight="semibold" size={15} numberOfLines={1}>
                            {item.merchant}
                          </AppText>
                          <AppText size={13} tone="muted" numberOfLines={1}>
                            {dayLineKo(item.date, today)} · {CATEGORY_LABEL[item.category]}
                            {!defaultEventId && item.eventTitle ? ` · ${item.eventTitle}` : ""}
                          </AppText>
                        </View>
                        <AppText weight="bold" size={15}>
                          {formatWon(item.amount)}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </ScrollView>

            {parsedItems.length > 0 && (
              <View style={styles.buttons}>
                {selectedParsed.length === 1 && (
                  <WideButton
                    label="직접 고치기"
                    kind="sub"
                    onPress={() => handleFillManualFromItem(selectedParsed[0])}
                    style={styles.delete}
                  />
                )}
                <WideButton
                  label={
                    selectedParsed.length === 1
                      ? "상자에 넣기"
                      : selectedParsed.length > 1
                        ? `${selectedParsed.length}건 상자에 넣기`
                        : "담을 내역을 골라 주세요"
                  }
                  disabled={selectedParsed.length === 0}
                  onPress={handleSaveSelectedParsed}
                  style={styles.flex}
                />
              </View>
            )}
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function CategoryChoice({
  category,
  active,
  onPress,
}: {
  category: Category;
  active: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.category, active && { backgroundColor: colors["primary-fill"] }]}
    >
      <ObjectImage object={objectForSpend(category, "")} size={40} />
      <AppText
        weight={active ? "bold" : "medium"}
        size={13}
        tone={active ? "on-primary" : "ink-2"}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {CATEGORY_LABEL[category]}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.6)" },
  sheet: {
    maxHeight: "92%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 20,
    paddingHorizontal: 22,
    paddingBottom: BOTTOM_INSET + 14,
    gap: 12,
  },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { lineHeight: 32 },
  modeSwitch: {
    flexDirection: "row",
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  modeTab: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: "center",
  },
  form: { gap: 16, paddingBottom: 4 },
  hero: { flexDirection: "row", alignItems: "center", gap: 14 },
  categories: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
  category: { width: "25%", alignItems: "center", gap: 3, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 4 },
  pasteInput: { minHeight: 112, textAlignVertical: "top", lineHeight: 22 },
  parsedList: { gap: 8 },
  parsedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  parsedInfo: { flex: 1, gap: 2 },
  buttons: { flexDirection: "row", gap: 10 },
  delete: { paddingHorizontal: 18 },
});

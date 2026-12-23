// 쓴 돈을 적고 고치고 지우는 창. 홈, 하루 보기, 일정 상세가 함께 쓴다.
import { CATEGORY_LABEL } from "@planny/core/categories";
import { dayLineKo, isSupportedDate } from "@planny/core/date";
import { objectForSpend } from "@planny/core/month-box";
import { CATEGORIES, type Category, type ISODate, type Transaction } from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useState } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ObjectImage } from "@/box/ObjectImage";
import { AmountInput } from "@/components/AmountInput";
import { AppText } from "@/components/AppText";
import { DateStepper } from "@/components/DateStepper";
import { Field, Input, WideButton } from "@/components/form";
import { useAppTheme } from "@/theme/ThemeProvider";
import { BOTTOM_INSET } from "@/theme/insets";

const MAX_AMOUNT = 100_000_000;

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
  const { today } = useAppData();
  const { colors } = useAppTheme();
  const [date, setDate] = useState<ISODate>(() => (editing ? editing.date : defaultDate));
  const [merchant, setMerchant] = useState(() => (editing ? editing.merchant : ""));
  const [amountText, setAmountText] = useState(() => (editing ? String(editing.amount) : ""));
  const [category, setCategory] = useState<Category>(() => (editing ? editing.category : "meal"));
  const [error, setError] = useState<string | null>(null);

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
      eventId: editing ? editing.eventId : defaultEventId,
    });
    onClose();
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
  form: { gap: 16, paddingBottom: 4 },
  hero: { flexDirection: "row", alignItems: "center", gap: 14 },
  categories: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
  category: { width: "25%", alignItems: "center", gap: 3, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 4 },
  buttons: { flexDirection: "row", gap: 10 },
  delete: { paddingHorizontal: 22 },
});

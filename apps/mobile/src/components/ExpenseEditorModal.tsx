// 지출 기록 추가·수정·삭제 모달 (홈 날짜 상세 & 일정 상세에서 공통 사용).

import { CATEGORY_LABEL } from "@planny/core/categories";
import { addDays, formatDateKo, isSupportedDate } from "@planny/core/date";
import { CATEGORIES, type Category, type ISODate, type Transaction } from "@planny/core/types";
import { useEffect, useState } from "react";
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

export function ExpenseEditorModal({
  visible,
  defaultDate,
  defaultEventId,
  editing = null,
  onClose,
  onSave,
  onDelete,
}: ExpenseEditorModalProps) {
  const { colors } = useAppTheme();
  const [date, setDate] = useState<ISODate>(defaultDate);
  const [merchant, setMerchant] = useState("");
  const [amountText, setAmountText] = useState("");
  const [category, setCategory] = useState<Category>("meal");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    if (editing) {
      setDate(editing.date);
      setMerchant(editing.merchant);
      setAmountText(String(editing.amount));
      setCategory(editing.category);
    } else {
      setDate(defaultDate);
      setMerchant("");
      setAmountText("");
      setCategory("meal");
    }
    setError(null);
  }, [visible, editing, defaultDate]);

  const handleSave = () => {
    const cleanMerchant = merchant.trim();
    const amount = Math.round(Number(amountText.replace(/[^0-9]/g, "")) || 0);
    if (!isSupportedDate(date)) {
      setError("날짜를 YYYY-MM-DD 형식으로 입력해 주세요.");
      return;
    }
    if (!cleanMerchant) {
      setError("어디서 썼는지 입력해 주세요.");
      return;
    }
    if (amount <= 0 || amount > 100_000_000) {
      setError("금액은 1원 이상 1억 원 이하로 입력해 주세요.");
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
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.backdrop, { backgroundColor: "rgba(0, 0, 0, 0.6)" }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.header}>
            <AppText weight="bold" size={18}>
              {editing ? "지출 수정" : "지출 기록 추가"}
            </AppText>
            <Pressable onPress={onClose} hitSlop={8}>
              <AppText weight="medium" size={14} tone="muted">
                닫기
              </AppText>
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
            <View style={styles.field}>
              <AppText weight="medium" size={13} tone="ink-2">
                날짜 {isSupportedDate(date) ? `· ${formatDateKo(date)}` : ""}
              </AppText>
              <View style={styles.dateRow}>
                <Pressable
                  onPress={() => isSupportedDate(date) && setDate(addDays(date, -1))}
                  style={[styles.stepBtn, { backgroundColor: colors["surface-2"] }]}
                >
                  <AppText weight="semibold" size={13} tone="ink-2">
                    -1일
                  </AppText>
                </Pressable>
                <TextInput
                  value={date}
                  onChangeText={setDate}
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
                  onPress={() => isSupportedDate(date) && setDate(addDays(date, 1))}
                  style={[styles.stepBtn, { backgroundColor: colors["surface-2"] }]}
                >
                  <AppText weight="semibold" size={13} tone="ink-2">
                    +1일
                  </AppText>
                </Pressable>
              </View>
            </View>

            <View style={styles.field}>
              <AppText weight="medium" size={13} tone="ink-2">
                내역 (가맹점)
              </AppText>
              <TextInput
                value={merchant}
                onChangeText={setMerchant}
                placeholder="예: 성수 파스타, 스타벅스"
                placeholderTextColor={colors.muted}
                maxLength={60}
                style={[
                  styles.input,
                  { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                ]}
              />
            </View>

            <View style={styles.field}>
              <AppText weight="medium" size={13} tone="ink-2">
                금액 (원)
              </AppText>
              <TextInput
                value={amountText}
                onChangeText={(t) => setAmountText(t.replace(/[^0-9]/g, ""))}
                placeholder="15000"
                placeholderTextColor={colors.muted}
                keyboardType="number-pad"
                style={[
                  styles.input,
                  { backgroundColor: colors["surface-2"], borderColor: colors.line, color: colors.ink },
                ]}
              />
            </View>

            <View style={styles.field}>
              <AppText weight="medium" size={13} tone="ink-2">
                카테고리
              </AppText>
              <View style={styles.chipWrap}>
                {CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => setCategory(cat)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active ? colors["primary-fill"] : colors["surface-2"],
                        },
                      ]}
                    >
                      <AppText
                        weight={active ? "semibold" : "medium"}
                        size={12}
                        tone={active ? "on-primary" : "ink-2"}
                      >
                        {CATEGORY_LABEL[cat]}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {error && (
              <AppText size={13} tone="critical">
                {error}
              </AppText>
            )}

            <View style={styles.buttonRow}>
              {editing && onDelete && (
                <Pressable
                  onPress={() => {
                    onDelete(editing.id);
                    onClose();
                  }}
                  style={[
                    styles.deleteBtn,
                    { backgroundColor: colors["surface-2"], borderColor: colors.line },
                  ]}
                >
                  <AppText weight="semibold" size={14} tone="critical">
                    삭제
                  </AppText>
                </Pressable>
              )}
              <Pressable
                onPress={handleSave}
                style={[styles.saveBtn, { backgroundColor: colors["primary-fill"] }]}
              >
                <AppText weight="semibold" size={15} tone="on-primary">
                  {editing ? "수정 저장" : "지출 저장"}
                </AppText>
              </Pressable>
            </View>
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
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: "88%",
    paddingTop: 18,
    paddingHorizontal: 20,
    paddingBottom: 28,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  form: {
    gap: 14,
    paddingBottom: 8,
  },
  field: {
    gap: 6,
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
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontFamily: FONTS.regular,
    fontSize: 15,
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
  buttonRow: {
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
});

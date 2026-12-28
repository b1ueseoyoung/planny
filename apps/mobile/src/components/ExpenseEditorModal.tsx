// 쓴 돈을 적고 고치고 지우는 창. 홈, 하루 보기, 일정 상세가 함께 쓴다.
// 새 지출을 적을 때는 '직접 적기', '문자 붙여넣기', '영수증 촬영'을 한 창에서 전환할 수 있다.
import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { dayLineKo, isSupportedDate } from "@planny/core/date";
import type { ParsedExpenseItem } from "@planny/core/expense-paste";
import { formatWon } from "@planny/core/format";
import { objectForSpend } from "@planny/core/month-box";
import { CATEGORIES, type Category, type ISODate, type Transaction } from "@planny/core/types";
import { useAppData } from "@planny/store";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Keyboard, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { MobileAiCreditSummary } from "@/api/ai-credits";
import { ObjectImage } from "@/box/ObjectImage";
import { AmountInput } from "@/components/AmountInput";
import { AppText } from "@/components/AppText";
import { DateStepper } from "@/components/DateStepper";
import { Field, Input, WideButton } from "@/components/form";
import { fetchMobileAiCredits, parseMobileExpenseText, parseMobileReceiptImage } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";
import { BOTTOM_INSET } from "@/theme/insets";

const MAX_AMOUNT = 100_000_000;
const MAX_PASTE_LENGTH = 4000;

type InputMode = "manual" | "paste" | "receipt";

interface SelectedReceiptImage {
  uri: string;
  base64: string;
  mimeType: string | null;
}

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
  const router = useRouter();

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

  const [receiptImage, setReceiptImage] = useState<SelectedReceiptImage | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptNotice, setReceiptNotice] = useState<string | null>(null);
  const [receiptItems, setReceiptItems] = useState<ParsedExpenseItem[]>([]);
  const [receiptExcludedIdx, setReceiptExcludedIdx] = useState<Record<number, boolean>>({});
  const [credits, setCredits] = useState<MobileAiCreditSummary | null>(null);

  useEffect(() => {
    if (mode !== "receipt" || !auth.authenticated) return;
    let active = true;
    void fetchMobileAiCredits().then((summary) => {
      if (active && summary) setCredits(summary);
    });
    return () => {
      active = false;
    };
  }, [auth.authenticated, mode]);

  const selectedParsed = parsedItems.filter((_, idx) => !excludedIdx[idx]);
  const selectedReceipt = receiptItems.filter((_, idx) => !receiptExcludedIdx[idx]);
  const displayedCredits = auth.authenticated ? credits : null;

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

  const analyzeReceipt = async (img: SelectedReceiptImage) => {
    if (receiptLoading) return;
    setReceiptLoading(true);
    setReceiptNotice(null);
    const res = await parseMobileReceiptImage(
      {
        imageBase64: img.base64,
        mimeType: img.mimeType,
        defaultDate,
        events: data.events,
      },
      auth.authenticated,
    );
    setReceiptLoading(false);
    if (res.credits) setCredits(res.credits);
    setReceiptItems(res.items);
    setReceiptExcludedIdx({});

    if (res.items.length === 0) {
      setReceiptNotice(res.notice ?? "영수증에서 결제 금액과 사용처를 찾지 못했어요");
      return;
    }
    setReceiptNotice(res.notice ?? `AI가 영수증에서 ${res.items.length}건을 읽었어요`);
  };

  const pickReceipt = async (source: "camera" | "library") => {
    if (receiptLoading) return;
    setReceiptNotice(null);

    if (source === "camera") {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setReceiptNotice("카메라 권한이 필요해요. 기기 설정에서 Planny의 카메라 접근을 허용해 주세요");
        return;
      }
    } else {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setReceiptNotice("사진 앨범 권한이 필요해요. 기기 설정에서 Planny의 사진 접근을 허용해 주세요");
        return;
      }
    }

    const pickerOptions: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      base64: true,
      quality: 0.6,
      allowsEditing: false,
    };
    const result =
      source === "camera"
        ? await ImagePicker.launchCameraAsync(pickerOptions)
        : await ImagePicker.launchImageLibraryAsync(pickerOptions);

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (!asset.base64) {
      setReceiptNotice("영수증 이미지 데이터를 읽지 못했어요. 다른 사진으로 시도해 주세요");
      return;
    }

    const nextImg: SelectedReceiptImage = {
      uri: asset.uri,
      base64: asset.base64,
      mimeType: asset.mimeType ?? null,
    };
    setReceiptImage(nextImg);
    setReceiptItems([]);
    setReceiptExcludedIdx({});
    await analyzeReceipt(nextImg);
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

  const saveItems = (items: ParsedExpenseItem[]) => {
    if (items.length === 0) return;
    for (const item of items) {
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

  const toggleReceiptItem = (index: number) => {
    setReceiptExcludedIdx((prev) => ({ ...prev, [index]: !prev[index] }));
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
            {(
              [
                { id: "manual", label: "직접 적기" },
                { id: "paste", label: "문자 붙여넣기" },
                { id: "receipt", label: "영수증 촬영" },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setMode(tab.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.modeTab, active && { backgroundColor: colors.surface }]}
                >
                  <AppText
                    weight={active ? "bold" : "medium"}
                    size={13}
                    tone={active ? "ink" : "ink-2"}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </AppText>
                </Pressable>
              );
            })}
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
        ) : mode === "paste" ? (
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
                <ParsedItemsList
                  items={parsedItems}
                  excluded={excludedIdx}
                  today={today}
                  hideEventTitle={Boolean(defaultEventId)}
                  onToggle={toggleParsedItem}
                />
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
                  onPress={() => saveItems(selectedParsed)}
                  style={styles.flex}
                />
              </View>
            )}
          </>
        ) : (
          <>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.form}
            >
              {displayedCredits && (
                <View style={[styles.creditPill, { backgroundColor: colors["surface-2"] }]}>
                  <Ionicons name="sparkles" size={13} color={colors.ai} />
                  <AppText weight="semibold" size={12} tone="ai">
                    이번 달 AI 크레딧 {displayedCredits.monthlyRemaining}/{displayedCredits.monthlyLimit}
                  </AppText>
                </View>
              )}

              {!auth.authenticated ? (
                <View style={[styles.authNoticeCard, { backgroundColor: colors["surface-2"] }]}>
                  <Ionicons name="receipt-outline" size={28} color={colors.ai} />
                  <AppText weight="bold" size={16}>
                    로그인하면 영수증을 바로 읽어요
                  </AppText>
                  <AppText size={14} tone="ink-2" style={styles.authNoticeText}>
                    영수증 사진에서 상호명·금액·날짜를 AI가 자동으로 정리해 드려요. 비로그인 상태에서는 사진이 외부로
                    전송되지 않아요.
                  </AppText>
                  <View style={styles.authNoticeActions}>
                    <WideButton
                      label="로그인하러 가기"
                      onPress={() => {
                        onClose();
                        router.push("/auth");
                      }}
                      style={styles.flex}
                    />
                  </View>
                </View>
              ) : (
                <>
                  <View style={styles.pickerRow}>
                    <Pressable
                      onPress={() => void pickReceipt("camera")}
                      disabled={receiptLoading}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.pickerCard,
                        {
                          backgroundColor: colors["surface-2"],
                          opacity: receiptLoading ? 0.55 : pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="camera-outline" size={26} color={colors.ink} />
                      <AppText weight="semibold" size={14}>
                        카메라로 찍기
                      </AppText>
                    </Pressable>
                    <Pressable
                      onPress={() => void pickReceipt("library")}
                      disabled={receiptLoading}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.pickerCard,
                        {
                          backgroundColor: colors["surface-2"],
                          opacity: receiptLoading ? 0.55 : pressed ? 0.8 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="images-outline" size={26} color={colors.ink} />
                      <AppText weight="semibold" size={14}>
                        앨범에서 고르기
                      </AppText>
                    </Pressable>
                  </View>

                  <AppText size={13} tone="muted">
                    사진은 지출 항목 추출에만 쓰이며 서버에 저장되지 않아요 · 인식 실패 시 크레딧은 차감되지 않아요
                  </AppText>

                  {receiptImage && (
                    <View style={[styles.previewBox, { backgroundColor: colors["surface-2"] }]}>
                      <Image
                        source={{ uri: receiptImage.uri }}
                        style={styles.previewImage}
                        resizeMode="cover"
                        accessibilityLabel="선택한 영수증 사진 미리보기"
                      />
                      <View style={styles.previewFooter}>
                        <AppText size={13} tone="ink-2" style={styles.flex}>
                          {receiptLoading ? "AI가 영수증을 읽고 있어요…" : "선택한 영수증"}
                        </AppText>
                        <Pressable
                          onPress={() => void analyzeReceipt(receiptImage)}
                          disabled={receiptLoading}
                          hitSlop={8}
                          accessibilityRole="button"
                        >
                          <AppText weight="semibold" size={13} tone="primary">
                            다시 읽기
                          </AppText>
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {receiptNotice && (
                    <AppText
                      size={14}
                      tone={receiptItems.length > 0 ? "ink-2" : "muted"}
                      accessibilityLiveRegion="polite"
                    >
                      {receiptNotice}
                    </AppText>
                  )}

                  {receiptItems.length > 0 && (
                    <ParsedItemsList
                      items={receiptItems}
                      excluded={receiptExcludedIdx}
                      today={today}
                      hideEventTitle={Boolean(defaultEventId)}
                      onToggle={toggleReceiptItem}
                    />
                  )}
                </>
              )}
            </ScrollView>

            {auth.authenticated && receiptItems.length > 0 && (
              <View style={styles.buttons}>
                {selectedReceipt.length === 1 && (
                  <WideButton
                    label="직접 고치기"
                    kind="sub"
                    onPress={() => handleFillManualFromItem(selectedReceipt[0])}
                    style={styles.delete}
                  />
                )}
                <WideButton
                  label={
                    selectedReceipt.length === 1
                      ? "상자에 넣기"
                      : selectedReceipt.length > 1
                        ? `${selectedReceipt.length}건 상자에 넣기`
                        : "담을 내역을 골라 주세요"
                  }
                  disabled={selectedReceipt.length === 0}
                  onPress={() => saveItems(selectedReceipt)}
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

function ParsedItemsList({
  items,
  excluded,
  today,
  hideEventTitle,
  onToggle,
}: {
  items: ParsedExpenseItem[];
  excluded: Record<number, boolean>;
  today: ISODate;
  hideEventTitle: boolean;
  onToggle: (index: number) => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.parsedList}>
      {items.map((item, idx) => {
        const checked = !excluded[idx];
        return (
          <Pressable
            key={`${item.date}-${item.merchant}-${item.amount}-${idx}`}
            onPress={() => onToggle(idx)}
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
                {!hideEventTitle && item.eventTitle ? ` · ${item.eventTitle}` : ""}
              </AppText>
            </View>
            <AppText weight="bold" size={15}>
              {formatWon(item.amount)}
            </AppText>
          </Pressable>
        );
      })}
    </View>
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
  creditPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  authNoticeCard: {
    borderRadius: 14,
    padding: 18,
    gap: 10,
    alignItems: "flex-start",
  },
  authNoticeText: { lineHeight: 21 },
  authNoticeActions: { flexDirection: "row", width: "100%", marginTop: 4 },
  pickerRow: { flexDirection: "row", gap: 10 },
  pickerCard: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  previewBox: { borderRadius: 14, overflow: "hidden" },
  previewImage: { width: "100%", height: 170 },
  previewFooter: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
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

// 확인할 결제 대기함 화면.
// 안드로이드 카드·페이 앱 알림에서 기기 내부 파싱으로 모인 결제를 확인한 뒤 상자에 담거나 고쳐서 저장한다.
// 자동으로 조용히 저장하지 않고, 중복 알림과 취소 알림을 거른 뒤 사용자의 확인을 거쳐 반영한다.

import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL } from "@planny/core/categories";
import { dayLineKo } from "@planny/core/date";
import { formatWon } from "@planny/core/format";
import { objectForSpend } from "@planny/core/month-box";
import type { PendingPaymentItem } from "@planny/core/payment-inbox";
import type { Transaction } from "@planny/core/types";
import { useAppData } from "@planny/store";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ObjectImage } from "@/box/ObjectImage";
import { AppText } from "@/components/AppText";
import { ExpenseEditorModal, type ExpenseDraft } from "@/components/ExpenseEditorModal";
import { WideButton } from "@/components/form";
import { usePaymentInbox } from "@/hooks/usePaymentInbox";
import { getPaymentNotificationBridge } from "@/native/payment-notification-runtime";
import { useAppTheme } from "@/theme/ThemeProvider";

export default function PaymentInboxScreen() {
  const { data, today, addTransaction } = useAppData();
  const { settings, items, store } = usePaymentInbox();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [editingItem, setEditingItem] = useState<PendingPaymentItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const nativeAvailable = getPaymentNotificationBridge().isAvailable();

  const confirmOne = (item: PendingPaymentItem) => {
    addTransaction({
      date: item.date,
      merchant: item.merchant,
      amount: item.amount,
      category: item.category,
      eventId: item.eventId,
    });
    store.removeItem(item.id);
    setNotice(`${item.merchant} ${formatWon(item.amount)}을 상자에 담았어요`);
  };

  const confirmAll = () => {
    if (items.length === 0) return;
    const count = items.length;
    for (const item of items) {
      addTransaction({
        date: item.date,
        merchant: item.merchant,
        amount: item.amount,
        category: item.category,
        eventId: item.eventId,
      });
    }
    store.removeItems(items.map((item) => item.id));
    setNotice(`결제 ${count}건을 모두 상자에 담았어요`);
  };

  const handleSaveEdited = (draft: ExpenseDraft) => {
    if (!editingItem) return;
    addTransaction(draft);
    store.removeItem(editingItem.id);
    setEditingItem(null);
    setNotice(`${draft.merchant} ${formatWon(draft.amount)}을 상자에 담았어요`);
  };

  const handleDismissEdited = () => {
    if (!editingItem) return;
    store.removeItem(editingItem.id);
    setEditingItem(null);
  };

  const runSampleSimulation = (kind: "approve" | "duplicate" | "cancel") => {
    if (!settings.enabled) store.setEnabled(true);
    const now = Date.now();
    const ctx = { today, existingTransactions: data.transactions, events: data.events };

    if (kind === "approve") {
      const res = store.ingest(
        {
          packageName: "com.shcard.smartpay",
          title: "신한 SOL페이 승인",
          text: `${today.slice(5).replace("-", "/")} 15,800원 일시불 스타벅스 강남점`,
          postedAt: now,
        },
        ctx,
      );
      setNotice(
        res.kind === "added"
          ? "샘플 카드 승인 알림을 대기함에 담았어요"
          : res.kind === "duplicate"
            ? "같은 결제가 이미 있어 중복으로 건너뛰었어요"
            : "알림을 처리하지 못했어요",
      );
      return;
    }

    if (kind === "duplicate") {
      const res = store.ingest(
        {
          packageName: "com.samsung.android.spay",
          title: "삼성 월렛 결제",
          text: `${today.slice(5).replace("-", "/")} 15,800원 스타벅스강남`,
          postedAt: now + 5_000,
        },
        ctx,
      );
      setNotice(
        res.kind === "duplicate"
          ? "삼성 월렛 중복 알림을 자동으로 걸러냈어요"
          : res.kind === "added"
            ? "대기함에 같은 결제가 없어 새로 담았어요"
            : "알림을 처리하지 못했어요",
      );
      return;
    }

    const res = store.ingest(
      {
        packageName: "com.shcard.smartpay",
        title: "신한 SOL페이 승인취소",
        text: `${today.slice(5).replace("-", "/")} 승인취소 15,800원 스타벅스 강남점`,
        postedAt: now + 10_000,
      },
      ctx,
    );
    setNotice(
      res.kind === "cancelled"
        ? `취소 알림을 감지해 ${res.merchant} ${formatWon(res.amount)} 대기 항목을 자동으로 지웠어요`
        : "대기함에 일치하는 승인 내역이 없어 취소 알림만 건너뛰었어요",
    );
  };

  const editingTransaction: Transaction | null = editingItem
    ? {
        id: editingItem.id,
        date: editingItem.date,
        merchant: editingItem.merchant,
        amount: editingItem.amount,
        category: editingItem.category,
        eventId: editingItem.eventId,
      }
    : null;

  return (
    <View style={[styles.screen, { backgroundColor: colors.page }]}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom + 28, 36) }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.head}>
          <AppText weight="bold" size={14} tone="primary">
            결제 알림 자동 기록
          </AppText>
          <AppText weight="bold" size={28} style={styles.title}>
            확인할 결제 {items.length > 0 ? `${items.length}건` : ""}
          </AppText>
          <AppText size={15} tone="ink-2" style={styles.subtitle}>
            카드·페이 앱 알림을 기기 안에서만 정리해 모아 뒀어요. 확인한 항목만 이번 달 상자에 들어가요.
          </AppText>
        </View>

        {notice && (
          <View style={[styles.noticeBanner, { backgroundColor: colors["surface-2"] }]}>
            <AppText size={14} tone="ink-2" accessibilityLiveRegion="polite">
              {notice}
            </AppText>
          </View>
        )}

        {items.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <Ionicons name="checkmark-circle-outline" size={32} color={colors.good} />
            <AppText weight="bold" size={17}>
              확인할 결제가 없어요
            </AppText>
            <AppText size={14} tone="ink-2" style={styles.emptyText}>
              {settings.enabled
                ? "선택한 카드·페이 앱에서 결제 알림이 오면 중복·취소를 거른 뒤 이곳에 모여요."
                : "설정에서 결제 알림 자동 기록을 켜면 카드·페이 결제 알림이 자동으로 이곳에 모여요."}
            </AppText>
            <WideButton
              label="자동 기록 설정 보기"
              kind="sub"
              onPress={() => router.navigate("/settings")}
            />
          </View>
        ) : (
          <View style={styles.list}>
            {items.map((item) => (
              <View
                key={item.id}
                style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}
              >
                <View style={styles.cardTop}>
                  <ObjectImage object={objectForSpend(item.category, item.merchant)} size={44} />
                  <View style={styles.flex}>
                    <View style={styles.badgeRow}>
                      <View style={[styles.appBadge, { backgroundColor: colors["surface-2"] }]}>
                        <AppText weight="semibold" size={11} tone="ink-2">
                          {item.appLabel}
                        </AppText>
                      </View>
                      {item.eventTitle && (
                        <View style={[styles.appBadge, { backgroundColor: colors["primary-soft"] }]}>
                          <AppText weight="semibold" size={11} tone="primary" numberOfLines={1}>
                            {item.eventTitle} 연결
                          </AppText>
                        </View>
                      )}
                    </View>
                    <AppText weight="bold" size={16} numberOfLines={1}>
                      {item.merchant}
                    </AppText>
                    <AppText size={13} tone="muted">
                      {dayLineKo(item.date, today)} · {CATEGORY_LABEL[item.category]}
                    </AppText>
                  </View>
                  <AppText weight="bold" size={17}>
                    {formatWon(item.amount)}
                  </AppText>
                </View>

                <View style={styles.cardActions}>
                  <Pressable
                    onPress={() => store.removeItem(item.id)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.smallBtn,
                      { backgroundColor: colors["surface-2"], opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <AppText weight="medium" size={13} tone="muted">
                      무시
                    </AppText>
                  </Pressable>
                  <Pressable
                    onPress={() => setEditingItem(item)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.smallBtn,
                      { backgroundColor: colors["surface-2"], opacity: pressed ? 0.75 : 1 },
                    ]}
                  >
                    <AppText weight="semibold" size={13} tone="ink">
                      고치기
                    </AppText>
                  </Pressable>
                  <Pressable
                    onPress={() => confirmOne(item)}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                      styles.confirmBtn,
                      { backgroundColor: colors["primary-fill"], opacity: pressed ? 0.85 : 1 },
                    ]}
                  >
                    <AppText weight="bold" size={13} tone="on-primary">
                      상자에 넣기
                    </AppText>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        )}

        {!nativeAvailable && (
          <View style={[styles.simBox, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <AppText weight="bold" size={15}>
              미리 체험해 보기 (Expo Go · iOS)
            </AppText>
            <AppText size={13} tone="muted" style={styles.simDesc}>
              실제 백그라운드 결제 알림 수신은 Android APK에서 동작해요. 여기서는 승인 → 중복 감지 → 취소 자동 제거
              흐름을 눌러 테스트해 볼 수 있어요.
            </AppText>
            <View style={styles.simButtons}>
              <Pressable
                onPress={() => runSampleSimulation("approve")}
                accessibilityRole="button"
                style={[styles.simBtn, { backgroundColor: colors["surface-2"] }]}
              >
                <AppText weight="semibold" size={13} tone="ink">
                  카드 승인
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => runSampleSimulation("duplicate")}
                accessibilityRole="button"
                style={[styles.simBtn, { backgroundColor: colors["surface-2"] }]}
              >
                <AppText weight="semibold" size={13} tone="ink">
                  페이 중복
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => runSampleSimulation("cancel")}
                accessibilityRole="button"
                style={[styles.simBtn, { backgroundColor: colors["surface-2"] }]}
              >
                <AppText weight="semibold" size={13} tone="critical">
                  승인 취소
                </AppText>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>

      {items.length >= 2 && (
        <View
          style={[
            styles.footer,
            {
              backgroundColor: colors.page,
              borderTopColor: colors.line,
              paddingBottom: Math.max(insets.bottom, 14),
            },
          ]}
        >
          <WideButton label={`${items.length}건 모두 상자에 넣기`} onPress={confirmAll} />
        </View>
      )}

      <ExpenseEditorModal
        visible={editingItem !== null}
        defaultDate={editingItem?.date ?? today}
        defaultEventId={editingItem?.eventId}
        editing={editingTransaction}
        onClose={() => setEditingItem(null)}
        onSave={handleSaveEdited}
        onDelete={handleDismissEdited}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 6, gap: 16 },
  head: { gap: 4 },
  title: { lineHeight: 36 },
  subtitle: { lineHeight: 22, marginTop: 2 },
  noticeBanner: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11 },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 22,
    gap: 10,
    alignItems: "flex-start",
  },
  emptyText: { lineHeight: 21 },
  list: { gap: 12 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 3 },
  appBadge: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  cardActions: { flexDirection: "row", gap: 8 },
  smallBtn: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  simBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    marginTop: 4,
  },
  simDesc: { lineHeight: 19 },
  simButtons: { flexDirection: "row", gap: 8 },
  simBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  footer: {
    borderTopWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 12,
  },
});

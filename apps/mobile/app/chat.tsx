// AI 소비·일정 질문 화면.
// 상자 홈의 '왜 그런지 물어보기'나 소비 분석에서 진입하며, 로그인 시 계정별 AI 크레딧을 연동한다.
// 비로그인 상태에서는 서버 전송 없이 기기 내 규칙 분석으로 바로 답한다.

import { Ionicons } from "@expo/vector-icons";
import { buildStarterQuestions } from "@planny/core/assistant/engine";
import type { ChatTurn, SuggestedEventAction } from "@planny/core/assistant/types";
import { formatRangeKo } from "@planny/core/date";
import { formatCompact, formatWon } from "@planny/core/format";
import { objectForEvent } from "@planny/core/month-box";
import { useAppData } from "@planny/store";
import { useRouter } from "expo-router";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MobileAiCreditSummary } from "@/api/ai-credits";
import { ObjectImage } from "@/box/ObjectImage";
import { AppText } from "@/components/AppText";
import { Input, WideButton } from "@/components/form";
import { askMobileAiChat, fetchMobileAiCredits } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";

const MAX_QUESTION_LENGTH = 300;

interface MessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  source?: "ai" | "rules";
  notice?: string | null;
  followUps?: string[];
  suggestedEvent?: SuggestedEventAction;
  savedEventId?: string;
}

export default function ChatScreen() {
  const {
    data,
    today,
    fixedExpenses,
    monthlyBudgets,
    savedGoals,
    excludedCategories,
    dailyBaseline,
    auth,
    addEvent,
  } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [credits, setCredits] = useState<MobileAiCreditSummary | null>(null);
  const nextIdRef = useRef(0);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (!auth.authenticated) return;
    let active = true;
    void fetchMobileAiCredits().then((summary) => {
      if (active && summary) setCredits(summary);
    });
    return () => {
      active = false;
    };
  }, [auth.authenticated]);

  const starters = useMemo(() => {
    const core = buildStarterQuestions(data, today);
    const list = [
      "이번 주에 약속 하나 더 잡아도 될까?",
      ...core.slice(0, 2),
      "이번 주 토요일 성수동 친구 모임 일정 추가해 줘",
    ];
    return [...new Set(list)];
  }, [data, today]);

  const displayedCredits = auth.authenticated ? credits : null;
  const latestFollowUps = [...messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.followUps && m.followUps.length > 0)?.followUps;

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    });
  };

  const ask = async (raw: string) => {
    const question = raw.trim();
    if (!question || loading) return;

    Keyboard.dismiss();
    const userMsg: MessageItem = {
      id: `u-${++nextIdRef.current}`,
      role: "user",
      text: question,
    };
    const history: ChatTurn[] = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);
    scrollToBottom();

    const res = await askMobileAiChat(
      {
        question,
        today,
        history,
        data,
        fixedExpenses,
        monthlyBudgets,
        savedGoals,
        excludedCategories,
        dailyBaseline,
      },
      auth.authenticated,
    );

    if (res.credits) setCredits(res.credits);
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${++nextIdRef.current}`,
        role: "assistant",
        text: res.reply,
        source: res.source,
        notice: res.notice,
        followUps: res.followUps,
        suggestedEvent: res.suggestedEvent,
      },
    ]);
    setLoading(false);
    scrollToBottom();
  };

  const saveSuggestedEvent = (msgId: string, action: SuggestedEventAction) => {
    const created = addEvent(action.prediction, action.source);
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, savedEventId: created.id } : m)));
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: colors.page }]}
      behavior="padding"
      keyboardVerticalOffset={insets.top + 44}
    >
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* 상단 제목 + 크레딧 표시 */}
        <View style={styles.head}>
          <View style={styles.headRow}>
            <View style={styles.flex}>
              <AppText weight="bold" size={14} tone="ai">
                Planny AI
              </AppText>
              <AppText weight="bold" size={28} style={styles.title}>
                소비·일정 물어보기
              </AppText>
            </View>
            {messages.length > 0 && (
              <Pressable
                onPress={() => setMessages([])}
                hitSlop={10}
                accessibilityRole="button"
                style={[styles.resetBtn, { backgroundColor: colors["surface-2"] }]}
              >
                <AppText weight="semibold" size={13} tone="ink-2">
                  새 질문
                </AppText>
              </Pressable>
            )}
          </View>
          <AppText size={15} tone="ink-2" style={styles.subtitle}>
            이번 달 예산 여유부터 &ldquo;토요일 모임 일정 추가해 줘&rdquo;까지 바로 물어볼 수 있어요
          </AppText>

          {displayedCredits && (
            <View style={[styles.creditPill, { backgroundColor: colors["surface-2"] }]}>
              <Ionicons name="sparkles" size={13} color={colors.ai} />
              <AppText weight="semibold" size={12} tone="ai">
                이번 달 AI 크레딧 {displayedCredits.monthlyRemaining}/{displayedCredits.monthlyLimit}
              </AppText>
              {displayedCredits.monthlyRemaining === 0 && (
                <AppText size={12} tone="muted">
                  · {displayedCredits.resetDate} 초기화
                </AppText>
              )}
            </View>
          )}
        </View>

        {displayedCredits && displayedCredits.monthlyRemaining === 0 && (
          <View style={[styles.exhaustedBox, { backgroundColor: colors.surface, borderColor: colors.line }]}>
            <AppText size={13} tone="ink-2" style={styles.bodyText}>
              이번 달 AI 크레딧을 모두 사용했어요. {displayedCredits.resetDate}에 다시 채워지며, 규칙 분석으로는 계속 무료로 질문할 수 있어요.
            </AppText>
          </View>
        )}

        {/* 대화 내역 또는 추천 질문 */}
        {messages.length === 0 ? (
          <View style={styles.starters}>
            <AppText weight="bold" size={16}>
              이런 질문부터 시작해 보세요
            </AppText>
            {starters.map((q) => (
              <Pressable
                key={q}
                onPress={() => void ask(q)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.starterCard,
                  { backgroundColor: colors["surface-2"], opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <AppText weight="medium" size={15} style={styles.flex}>
                  {q}
                </AppText>
                <Ionicons name="chevron-forward" size={16} color={colors.muted} />
              </Pressable>
            ))}
          </View>
        ) : (
          <View style={styles.messages}>
            {messages.map((msg) =>
              msg.role === "user" ? (
                <View key={msg.id} style={styles.userRow}>
                  <View style={[styles.userBubble, { backgroundColor: colors["primary-fill"] }]}>
                    <AppText size={15} tone="on-primary" style={styles.bodyText}>
                      {msg.text}
                    </AppText>
                  </View>
                </View>
              ) : (
                <View key={msg.id} style={styles.assistantRow}>
                  <View style={[styles.assistantBubble, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                    <View style={styles.sourceBadge}>
                      <Ionicons name="sparkles" size={12} color={colors.ai} />
                      <AppText weight="bold" size={12} tone="ai">
                        {msg.source === "ai" ? "AI 답변" : "규칙 분석"}
                      </AppText>
                    </View>
                    <AppText size={15} style={styles.bodyText}>
                      {msg.text}
                    </AppText>

                    {msg.suggestedEvent && (
                      <View style={[styles.eventCard, { backgroundColor: colors["surface-2"] }]}>
                        <View style={styles.eventHead}>
                          <ObjectImage
                            object={objectForEvent(
                              msg.suggestedEvent.prediction.title,
                              msg.suggestedEvent.prediction.eventType,
                              msg.suggestedEvent.prediction.items,
                            )}
                            size={44}
                          />
                          <View style={styles.flex}>
                            <AppText weight="bold" size={15} numberOfLines={1}>
                              {msg.suggestedEvent.prediction.title}
                            </AppText>
                            <AppText size={13} tone="muted">
                              {formatRangeKo(
                                msg.suggestedEvent.prediction.startDate,
                                msg.suggestedEvent.prediction.endDate,
                              )}
                            </AppText>
                          </View>
                          <AppText weight="bold" size={15}>
                            {formatWon(msg.suggestedEvent.estimatedTotal)}
                          </AppText>
                        </View>

                        <AppText size={13} tone="ink-2">
                          {Number(msg.suggestedEvent.month.slice(5))}월 예상 잔액{" "}
                          {formatCompact(msg.suggestedEvent.projectedBalanceBefore)}원 →{" "}
                          <AppText
                            weight="bold"
                            size={13}
                            tone={msg.suggestedEvent.projectedBalanceAfter < 0 ? "critical" : "good"}
                          >
                            {formatCompact(msg.suggestedEvent.projectedBalanceAfter)}원
                          </AppText>
                        </AppText>

                        {msg.savedEventId ? (
                          <Pressable
                            onPress={() =>
                              router.push({ pathname: "/events/[id]", params: { id: msg.savedEventId! } })
                            }
                            accessibilityRole="button"
                            style={[styles.savedRow, { backgroundColor: colors.surface }]}
                          >
                            <AppText weight="semibold" size={14} tone="good">
                              상자에 담았어요
                            </AppText>
                            <AppText weight="bold" size={14} tone="primary">
                              일정 보기 ›
                            </AppText>
                          </Pressable>
                        ) : (
                          <WideButton
                            label="상자에 바로 담기"
                            onPress={() => saveSuggestedEvent(msg.id, msg.suggestedEvent!)}
                          />
                        )}
                      </View>
                    )}

                    {msg.notice && (
                      <AppText size={12} tone="muted" style={styles.noticeText}>
                        {msg.notice}
                      </AppText>
                    )}
                  </View>
                </View>
              ),
            )}

            {loading && (
              <View style={[styles.assistantBubble, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                <AppText size={14} tone="muted">
                  기록을 집계하고 답변을 정리하고 있어요…
                </AppText>
              </View>
            )}

            {!loading && latestFollowUps && latestFollowUps.length > 0 && (
              <View style={styles.followUps}>
                {latestFollowUps.map((q) => (
                  <Pressable
                    key={q}
                    onPress={() => void ask(q)}
                    accessibilityRole="button"
                    style={[styles.followUpChip, { backgroundColor: colors["surface-2"] }]}
                  >
                    <AppText weight="medium" size={13} tone="ink-2">
                      {q}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* 하단 입력 바 */}
      <View
        style={[
          styles.inputBar,
          {
            backgroundColor: colors.page,
            borderTopColor: colors.line,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <Input
          value={input}
          onChangeText={setInput}
          placeholder="질문하거나 '토요일 모임 추가해 줘' 입력"
          accessibilityLabel="소비나 일정 질문 입력"
          maxLength={MAX_QUESTION_LENGTH}
          returnKeyType="send"
          onSubmitEditing={() => void ask(input)}
          style={styles.textInput}
        />
        <Pressable
          onPress={() => void ask(input)}
          disabled={!input.trim() || loading}
          accessibilityRole="button"
          accessibilityLabel="질문 보내기"
          style={({ pressed }) => [
            styles.sendBtn,
            {
              backgroundColor: colors["primary-fill"],
              opacity: !input.trim() || loading ? 0.4 : pressed ? 0.85 : 1,
            },
          ]}
        >
          <Ionicons name="arrow-up" size={20} color={colors["on-primary"]} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 24, gap: 16 },
  head: { gap: 4 },
  headRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  title: { lineHeight: 36 },
  subtitle: { lineHeight: 22, marginTop: 2 },
  resetBtn: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, marginTop: 4 },
  creditPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 8,
  },
  exhaustedBox: { borderRadius: 14, borderWidth: 1, padding: 13 },
  starters: { gap: 10, marginTop: 4 },
  starterCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 14,
  },
  messages: { gap: 12 },
  userRow: { alignItems: "flex-end" },
  userBubble: {
    maxWidth: "84%",
    borderRadius: 18,
    borderTopRightRadius: 6,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  assistantRow: { alignItems: "flex-start" },
  assistantBubble: {
    maxWidth: "94%",
    borderRadius: 18,
    borderTopLeftRadius: 6,
    borderWidth: 1,
    padding: 15,
    gap: 8,
  },
  sourceBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  bodyText: { lineHeight: 22 },
  eventCard: { borderRadius: 12, padding: 12, gap: 10, marginTop: 4 },
  eventHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  savedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeText: { lineHeight: 18 },
  followUps: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  followUpChip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  inputBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  textInput: { flex: 1 },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
});

// 모바일 소비 분석 화면.
// 달력의 월 요약 아래 '소비 분석 보기'에서 진입한다.
// 통계·전월 비교·월별 추이·예측 정확도는 기기 내 @planny/core로 즉시 계산하고,
// AI 소비 코칭은 사용자가 직접 버튼을 눌렀을 때만 호출해 불필요한 크레딧 차감을 막는다.

import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { formatCompact, formatWon } from "@planny/core/format";
import {
  buildInsights,
  buildMonthComparison,
  buildMonthlyTrend,
  buildNarrativeSummary,
  buildPredictionAccuracy,
} from "@planny/core/insights";
import { objectForSpend } from "@planny/core/month-box";
import { useAppData } from "@planny/store";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { MobileAiCreditSummary } from "@/api/ai-credits";
import { ObjectImage } from "@/box/ObjectImage";
import { AppText } from "@/components/AppText";
import { DisplayText } from "@/components/DisplayText";
import { WideButton } from "@/components/form";
import { fetchMobileAiCredits, fetchMobileInsightsCoaching } from "@/platform/mobile-platform";
import { useAppTheme } from "@/theme/ThemeProvider";

type PeriodMode = "30d" | "90d" | "compare";

interface CoachingState {
  summary: string;
  source: "ai" | "rules";
  notice: string | null;
}

const PERIOD_OPTIONS: { id: PeriodMode; label: string }[] = [
  { id: "30d", label: "최근 30일" },
  { id: "90d", label: "최근 3개월" },
  { id: "compare", label: "전월 비교" },
];

export default function InsightsScreen() {
  const { data, today, monthlyBudgets, auth } = useAppData();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [period, setPeriod] = useState<PeriodMode>("30d");
  const [credits, setCredits] = useState<MobileAiCreditSummary | null>(null);
  const [coaching, setCoaching] = useState<CoachingState | null>(null);
  const [coachingLoading, setCoachingLoading] = useState(false);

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

  const days = period === "90d" ? 90 : 30;
  const report = useMemo(() => buildInsights(data, today, days), [data, today, days]);
  const comparison = useMemo(() => buildMonthComparison(data, today), [data, today]);
  const trend = useMemo(() => buildMonthlyTrend(data, today, 6, monthlyBudgets), [data, monthlyBudgets, today]);
  const accuracy = useMemo(() => buildPredictionAccuracy(data, today), [data, today]);
  const fallbackNarrative = useMemo(
    () => buildNarrativeSummary(report, comparison, accuracy),
    [accuracy, comparison, report],
  );

  const displayedCredits = auth.authenticated ? credits : null;
  const maxTrend = useMemo(
    () => Math.max(1, ...trend.map((point) => Math.max(point.spent, point.budget))),
    [trend],
  );
  const maxCompareCategory = useMemo(
    () => Math.max(1, ...comparison.byCategory.map((c) => Math.max(c.current, c.previous))),
    [comparison.byCategory],
  );

  const handleSelectPeriod = (next: PeriodMode) => {
    setPeriod(next);
    setCoaching(null);
  };

  const requestCoaching = async () => {
    if (coachingLoading) return;
    setCoachingLoading(true);
    const monthPaceDiff =
      comparison.previousSameDayTotal > 0 ? comparison.currentTotal - comparison.previousSameDayTotal : null;

    const res = await fetchMobileInsightsCoaching(
      {
        days: report.days,
        total: report.total,
        previousTotal: report.previousTotal,
        topCategories: report.byCategory.slice(0, 4).map((c) => ({
          label: CATEGORY_LABEL[c.category],
          amount: c.amount,
          sharePercent: Math.round(c.share * 100),
        })),
        monthPaceDiff,
        accuracyScore: accuracy.averageAccuracy,
        fallbackNarrative: fallbackNarrative || "최근 소비 기록을 모으면 더 정확한 소비 요약을 보여드릴게요.",
      },
      auth.authenticated,
    );

    if (res.credits) setCredits(res.credits);
    setCoaching({
      summary: res.summary,
      source: res.source,
      notice: res.notice,
    });
    setCoachingLoading(false);
  };

  const periodDiff = report.total - report.previousTotal;
  const compareDiff = comparison.currentTotal - comparison.previousSameDayTotal;
  const currentMonthNum = Number(comparison.currentMonth.slice(5));
  const previousMonthNum = Number(comparison.previousMonth.slice(5));

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.page }]}
      contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom + 28, 36) }]}
      showsVerticalScrollIndicator={false}
    >
      {/* 상단 제목 + 크레딧 표시 */}
      <View style={styles.head}>
        <AppText weight="bold" size={14} tone="primary">
          소비 리포트
        </AppText>
        <AppText weight="bold" size={28} style={styles.title}>
          소비 분석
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

      {/* 기간 전환 탭 */}
      <View style={[styles.segmented, { backgroundColor: colors["surface-2"] }]}>
        {PERIOD_OPTIONS.map((option) => {
          const active = period === option.id;
          return (
            <Pressable
              key={option.id}
              onPress={() => handleSelectPeriod(option.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={[styles.segmentBtn, active && { backgroundColor: colors["primary-fill"] }]}
            >
              <AppText weight={active ? "bold" : "medium"} size={14} tone={active ? "on-primary" : "ink-2"}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {/* 핵심 요약 카드 + AI 코칭 요청 */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        {period === "compare" ? (
          <>
            <AppText weight="medium" size={14} tone="ink-2">
              {currentMonthNum}월 1일 ~ {comparison.daysElapsed}일 지출
            </AppText>
            <DisplayText size={32}>{formatWon(comparison.currentTotal)}</DisplayText>
            <AppText size={14} tone={compareDiff > 0 ? "critical" : compareDiff < 0 ? "good" : "ink-2"}>
              {comparison.previousSameDayTotal > 0
                ? `${previousMonthNum}월 같은 날까지보다 ${formatCompact(Math.abs(compareDiff))}원 ${
                    compareDiff > 0 ? "더 쓰고 있어요" : compareDiff < 0 ? "덜 쓰고 있어요" : "비슷해요"
                  }`
                : `${previousMonthNum}월 비교 기록이 아직 없어요`}
            </AppText>
            {comparison.previousFullTotal > 0 && (
              <AppText size={13} tone="muted">
                {previousMonthNum}월 전체 지출 {formatWon(comparison.previousFullTotal)}
              </AppText>
            )}
          </>
        ) : (
          <>
            <AppText weight="medium" size={14} tone="ink-2">
              최근 {report.days}일 동안 쓴 돈
            </AppText>
            <DisplayText size={32}>{formatWon(report.total)}</DisplayText>
            <AppText size={14} tone={periodDiff > 0 ? "critical" : periodDiff < 0 ? "good" : "ink-2"}>
              {report.previousTotal > 0
                ? `직전 ${report.days}일보다 ${formatCompact(Math.abs(periodDiff))}원 ${
                    periodDiff > 0 ? "늘었어요" : periodDiff < 0 ? "줄었어요" : "비슷해요"
                  }`
                : `하루 평균 ${formatCompact(Math.round(report.total / Math.max(report.days, 1)))}원 썼어요`}
            </AppText>
          </>
        )}

        <View style={[styles.divider, { backgroundColor: colors.line }]} />

        <View style={styles.coachBox}>
          <View style={styles.coachHead}>
            <Ionicons name="sparkles" size={14} color={colors.ai} />
            <AppText weight="bold" size={13} tone="ai">
              {coaching?.source === "ai" ? "AI 소비 코칭" : "소비 요약"}
            </AppText>
          </View>
          <AppText size={15} style={styles.bodyText}>
            {coaching ? coaching.summary : fallbackNarrative || "지출 기록이 쌓이면 소비 패턴을 정리해 드려요."}
          </AppText>
          {coaching?.notice && (
            <AppText size={12} tone="muted" style={styles.noticeText}>
              {coaching.notice}
            </AppText>
          )}
          <Pressable
            onPress={() => void requestCoaching()}
            disabled={coachingLoading}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.coachBtn,
              {
                backgroundColor: colors["surface-2"],
                opacity: coachingLoading ? 0.55 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Ionicons name="sparkles" size={15} color={colors.ai} />
            <AppText weight="semibold" size={14} tone="ai">
              {coachingLoading
                ? "AI 코칭 정리하는 중…"
                : coaching?.source === "ai"
                  ? "AI 코칭 다시 받기"
                  : auth.authenticated
                    ? "AI 코칭 받기 (크레딧 1회)"
                    : "규칙 요약 새로 고침"}
            </AppText>
          </Pressable>
        </View>
      </View>

      {/* 눈에 띄는 변화 */}
      {report.highlights.length > 0 && period !== "compare" && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <AppText weight="bold" size={17}>
            눈에 띄는 포인트
          </AppText>
          <View style={styles.list}>
            {report.highlights.map((line) => (
              <View key={line} style={styles.bulletRow}>
                <View style={[styles.bulletDot, { backgroundColor: colors.primary }]} />
                <AppText size={15} style={styles.bulletText}>
                  {line}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* 카테고리별 지출 / 전월 카테고리 비교 */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="bold" size={17}>
          {period === "compare" ? "카테고리별 전월 비교" : "어디에 가장 많이 썼을까"}
        </AppText>

        {period === "compare" ? (
          comparison.byCategory.length === 0 ? (
            <AppText size={14} tone="muted">
              비교할 지출 기록이 아직 없어요.
            </AppText>
          ) : (
            <View style={styles.list}>
              {comparison.byCategory.map((item) => (
                <View key={item.category} style={styles.categoryRow}>
                  <ObjectImage object={objectForSpend(item.category, CATEGORY_LABEL[item.category])} size={38} />
                  <View style={styles.flex}>
                    <View style={styles.rowBetween}>
                      <AppText weight="semibold" size={15}>
                        {CATEGORY_LABEL[item.category]}
                      </AppText>
                      <AppText
                        weight="bold"
                        size={14}
                        tone={item.diff > 0 ? "critical" : item.diff < 0 ? "good" : "muted"}
                      >
                        {item.diff === 0
                          ? "변동 없음"
                          : `${item.diff > 0 ? "+" : "-"}${formatCompact(Math.abs(item.diff))}원`}
                      </AppText>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: colors["surface-2"] }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            width: `${Math.max(4, Math.round((item.current / maxCompareCategory) * 100))}%`,
                            backgroundColor: colors["primary-fill"],
                          },
                        ]}
                      />
                    </View>
                    <AppText size={12} tone="muted">
                      이번 달 {formatCompact(item.current)}원 · 지난달 {formatCompact(item.previous)}원
                    </AppText>
                  </View>
                </View>
              ))}
            </View>
          )
        ) : report.byCategory.length === 0 ? (
          <AppText size={14} tone="muted">
            이 기간에 기록된 지출이 없어요.
          </AppText>
        ) : (
          <View style={styles.list}>
            {report.byCategory.map((item) => {
              const pct = Math.round(item.share * 100);
              return (
                <View key={item.category} style={styles.categoryRow}>
                  <ObjectImage object={objectForSpend(item.category, CATEGORY_LABEL[item.category])} size={38} />
                  <View style={styles.flex}>
                    <View style={styles.rowBetween}>
                      <AppText weight="semibold" size={15}>
                        {CATEGORY_LABEL[item.category]}
                      </AppText>
                      <AppText weight="bold" size={15}>
                        {formatWon(item.amount)}
                      </AppText>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: colors["surface-2"] }]}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            width: `${Math.max(4, pct)}%`,
                            backgroundColor: colors["primary-fill"],
                          },
                        ]}
                      />
                    </View>
                    <AppText size={12} tone="muted">
                      전체의 {pct}%
                      {item.previous > 0
                        ? ` · 이전보다 ${formatCompact(Math.abs(item.amount - item.previous))}원 ${
                            item.amount >= item.previous ? "증가" : "감소"
                          }`
                        : ""}
                    </AppText>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* 최근 6개월 월별 추이 */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="bold" size={17}>
          최근 6개월 지출 추이
        </AppText>
        <View style={styles.trendChart}>
          {trend.map((point) => {
            const over = point.spent > point.budget && point.budget > 0;
            const heightPct = Math.max(6, Math.round((point.spent / maxTrend) * 100));
            return (
              <View key={point.month} style={styles.trendCol}>
                <AppText size={11} tone="muted" numberOfLines={1}>
                  {point.spent > 0 ? formatCompact(point.spent) : "-"}
                </AppText>
                <View style={[styles.trendTrack, { backgroundColor: colors["surface-2"] }]}>
                  <View
                    style={[
                      styles.trendBar,
                      {
                        height: `${heightPct}%`,
                        backgroundColor: over
                          ? colors.critical
                          : point.isCurrent
                            ? colors.primary
                            : colors["primary-fill"],
                      },
                    ]}
                  />
                </View>
                <AppText weight={point.isCurrent ? "bold" : "medium"} size={12} tone={point.isCurrent ? "primary" : "ink-2"}>
                  {point.label}
                </AppText>
              </View>
            );
          })}
        </View>
      </View>

      {/* 일정 예측 정확도 */}
      {accuracy.count > 0 && accuracy.averageAccuracy !== null && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.rowBetween}>
            <AppText weight="bold" size={17}>
              일정 예측 정확도
            </AppText>
            <AppText weight="bold" size={18} tone="good">
              평균 {accuracy.averageAccuracy}%
            </AppText>
          </View>
          <AppText size={13} tone="muted">
            완료된 일정 {accuracy.count}건 · 예상 {formatWon(accuracy.totalPredicted)} / 실제{" "}
            {formatWon(accuracy.totalActual)}
          </AppText>
          <View style={styles.list}>
            {accuracy.entries.slice(0, 4).map((entry) => (
              <Pressable
                key={entry.eventId}
                onPress={() => router.push({ pathname: "/events/[id]", params: { id: entry.eventId } })}
                accessibilityRole="button"
                style={[styles.accuracyRow, { backgroundColor: colors["surface-2"] }]}
              >
                <View style={styles.flex}>
                  <AppText weight="semibold" size={14} numberOfLines={1}>
                    {entry.title}
                  </AppText>
                  <AppText size={12} tone="muted">
                    예상 {formatCompact(entry.predicted)}원 → 실제 {formatCompact(entry.actual)}원
                  </AppText>
                </View>
                <AppText weight="bold" size={14} tone={entry.accuracyPercent >= 80 ? "good" : "ink-2"}>
                  {entry.accuracyPercent}%
                </AppText>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* 자주 간 곳 & 일정 종류별 평균 */}
      {report.topMerchants.length > 0 && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <AppText weight="bold" size={17}>
            자주 간 곳
          </AppText>
          <View style={styles.list}>
            {report.topMerchants.map((merchant) => (
              <View key={merchant.merchant} style={styles.simpleRow}>
                <View style={styles.flex}>
                  <AppText weight="semibold" size={15} numberOfLines={1}>
                    {merchant.merchant}
                  </AppText>
                  <AppText size={12} tone="muted">
                    {CATEGORY_LABEL[merchant.category]} · {merchant.count}회
                  </AppText>
                </View>
                <AppText weight="bold" size={15}>
                  {formatWon(merchant.amount)}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      )}

      {report.eventTypes.length > 0 && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <AppText weight="bold" size={17}>
            약속 종류별 평균 지출
          </AppText>
          <View style={styles.list}>
            {report.eventTypes.map((item) => (
              <View key={item.eventType} style={styles.simpleRow}>
                <AppText weight="semibold" size={15}>
                  {EVENT_TYPE_LABEL[item.eventType]} ({item.count}회)
                </AppText>
                <AppText weight="bold" size={15}>
                  평균 {formatWon(item.average)}
                </AppText>
              </View>
            ))}
          </View>
        </View>
      )}

      <WideButton label="AI에게 더 물어보기" onPress={() => router.push("/chat")} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 6, gap: 16 },
  head: { gap: 4 },
  title: { lineHeight: 36 },
  creditPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 6,
  },
  segmented: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    paddingVertical: 9,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  divider: { height: 1, marginVertical: 4 },
  coachBox: { gap: 8 },
  coachHead: { flexDirection: "row", alignItems: "center", gap: 5 },
  bodyText: { lineHeight: 22 },
  noticeText: { lineHeight: 18 },
  coachBtn: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
    marginTop: 2,
  },
  list: { gap: 12, marginTop: 2 },
  bulletRow: { flexDirection: "row", alignItems: "flex-start", gap: 9 },
  bulletDot: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  bulletText: { flex: 1, lineHeight: 22 },
  categoryRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  barTrack: { height: 7, borderRadius: 4, overflow: "hidden", marginVertical: 5 },
  barFill: { height: "100%", borderRadius: 4 },
  trendChart: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 8,
  },
  trendCol: { flex: 1, alignItems: "center", gap: 6 },
  trendTrack: {
    width: "100%",
    maxWidth: 34,
    height: 110,
    borderRadius: 8,
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  trendBar: { width: "100%", borderRadius: 8 },
  accuracyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  simpleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
});

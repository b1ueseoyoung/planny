import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";
import type { ThemePreference } from "@/theme/colors";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "dark", label: "다크" },
  { value: "light", label: "라이트" },
  { value: "system", label: "시스템" },
];

export default function SettingsScreen() {
  const { preference, resolvedTheme, colors, setPreference } = useAppTheme();
  const insets = useSafeAreaInsets();

  const swatches: { name: string; color: string }[] = [
    { name: "primary", color: colors.primary },
    { name: "series-2", color: colors["series-2"] },
    { name: "series-3", color: colors["series-3"] },
    { name: "ai", color: colors.ai },
    { name: "good", color: colors.good },
    { name: "warning", color: colors.warning },
    { name: "critical", color: colors.critical },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.page }]}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16 }]}
    >
      <AppText weight="bold" size={24}>
        설정
      </AppText>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          화면 테마
        </AppText>
        <AppText size={13} tone="muted">
          현재 적용된 테마: {resolvedTheme === "dark" ? "다크" : "라이트"}
        </AppText>
        <View style={[styles.segment, { backgroundColor: colors["surface-2"] }]}>
          {THEME_OPTIONS.map((option) => {
            const active = preference === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setPreference(option.value)}
                style={[
                  styles.segmentItem,
                  active && { backgroundColor: colors["primary-fill"] },
                ]}
              >
                <AppText
                  weight={active ? "semibold" : "medium"}
                  size={14}
                  tone={active ? "on-primary" : "ink-2"}
                >
                  {option.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
        <AppText weight="semibold" size={16}>
          색상 토큰 · 글꼴 확인
        </AppText>
        <View style={styles.swatchRow}>
          {swatches.map((swatch) => (
            <View key={swatch.name} style={styles.swatchItem}>
              <View style={[styles.swatchDot, { backgroundColor: swatch.color }]} />
              <AppText size={11} tone="muted">
                {swatch.name}
              </AppText>
            </View>
          ))}
        </View>
        <View style={styles.fontSample}>
          <AppText weight="regular" size={14} tone="ink-2">
            Wanted Sans Regular · 이번 달 생활비 1,200,000원
          </AppText>
          <AppText weight="medium" size={14} tone="ink-2">
            Wanted Sans Medium · 이번 달 생활비 1,200,000원
          </AppText>
          <AppText weight="semibold" size={14}>
            Wanted Sans SemiBold · 이번 달 생활비 1,200,000원
          </AppText>
          <AppText weight="bold" size={14}>
            Wanted Sans Bold · 이번 달 생활비 1,200,000원
          </AppText>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 32,
    gap: 16,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  segment: {
    flexDirection: "row",
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    borderRadius: 9,
    paddingVertical: 10,
    alignItems: "center",
  },
  swatchRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  swatchItem: {
    alignItems: "center",
    gap: 4,
    minWidth: 52,
  },
  swatchDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  fontSample: {
    gap: 6,
    marginTop: 4,
  },
});

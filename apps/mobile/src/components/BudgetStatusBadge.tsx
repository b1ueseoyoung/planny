import type { BudgetStatus } from "@planny/core/types";
import { StyleSheet, View } from "react-native";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";

const STATUS_META: Record<BudgetStatus, { label: string; tone: "good" | "warning" | "critical" }> = {
  safe: { label: "여유", tone: "good" },
  tight: { label: "빠듯", tone: "warning" },
  over: { label: "초과", tone: "critical" },
};

export function BudgetStatusBadge({ status }: { status: BudgetStatus }) {
  const { colors } = useAppTheme();
  const meta = STATUS_META[status];

  return (
    <View style={[styles.badge, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}>
      <View style={[styles.dot, { backgroundColor: colors[meta.tone] }]} />
      <AppText weight="semibold" size={12} tone={meta.tone}>
        {meta.label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
});

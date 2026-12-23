// 날짜를 직접 적거나 하루씩 앞뒤로 옮기는 칸.
import { Ionicons } from "@expo/vector-icons";
import { addDays, isSupportedDate } from "@planny/core/date";
import type { ISODate } from "@planny/core/types";
import { Pressable, StyleSheet, View } from "react-native";
import { Input } from "@/components/form";
import { useAppTheme } from "@/theme/ThemeProvider";

export interface DateStepperProps {
  value: ISODate;
  onChange: (next: ISODate) => void;
  /** 화면을 읽어 주는 기능이 부를 이름 */
  label: string;
}

export function DateStepper({ value, onChange, label }: DateStepperProps) {
  const move = (days: number) => {
    if (isSupportedDate(value)) onChange(addDays(value, days));
  };
  return (
    <View style={styles.row}>
      <Step label="하루 전" icon="chevron-back" onPress={() => move(-1)} />
      <Input
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        accessibilityLabel={label}
        style={styles.input}
      />
      <Step label="하루 뒤" icon="chevron-forward" onPress={() => move(1)} />
    </View>
  );
}

function Step({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: "chevron-back" | "chevron-forward";
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.step, { backgroundColor: colors["surface-2"] }]}
    >
      <Ionicons name={icon} size={18} color={colors.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flex: 1, textAlign: "center" },
  step: { width: 48, height: 48, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});

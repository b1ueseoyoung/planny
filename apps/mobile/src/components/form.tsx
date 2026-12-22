// 여러 화면이 함께 쓰는 입력칸, 고르는 칩, 넓은 버튼.
import type { ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";
import { FONTS } from "@/theme/typography";

/** 이름표가 붙은 칸 */
export function Field({ label, children, style }: { label: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.field, style]}>
      <AppText weight="medium" size={14} tone="ink-2">
        {label}
      </AppText>
      {children}
    </View>
  );
}

export interface InputProps extends TextInputProps {
  /** 이미 surface-2 위에 놓인 칸이면 한 단계 다른 바탕을 쓴다 */
  raised?: boolean;
}

export function Input({ raised = false, style, ...rest }: InputProps) {
  const { colors } = useAppTheme();
  return (
    <TextInput
      placeholderTextColor={colors.muted}
      style={[styles.input, { backgroundColor: raised ? colors.page : colors["surface-2"], color: colors.ink }, style]}
      {...rest}
    />
  );
}

export function Chip({
  label,
  active,
  onPress,
  raised = false,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  raised?: boolean;
}) {
  const { colors } = useAppTheme();
  const idle = raised ? colors.page : colors["surface-2"];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.chip, { backgroundColor: active ? colors["primary-fill"] : idle }]}
    >
      <AppText weight={active ? "bold" : "medium"} size={14} tone={active ? "on-primary" : "ink-2"}>
        {label}
      </AppText>
    </Pressable>
  );
}

export interface WideButtonProps extends Omit<PressableProps, "style" | "children"> {
  label: string;
  /** main: 화면에서 가장 중요한 일 하나, sub: 그 밖의 일 */
  kind?: "main" | "sub";
  style?: StyleProp<ViewStyle>;
}

export function WideButton({ label, kind = "main", disabled, style, ...rest }: WideButtonProps) {
  const { colors } = useAppTheme();
  const main = kind === "main" && !disabled;
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled === true }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: main ? colors["primary-fill"] : colors["surface-2"], opacity: pressed ? 0.85 : 1 },
        style,
      ]}
      {...rest}
    >
      <AppText weight="bold" size={16} tone={disabled ? "muted" : main ? "on-primary" : "ink"}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: 7 },
  input: {
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.medium,
    fontSize: 16,
  },
  chip: { borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9 },
  button: {
    minHeight: 50,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
});

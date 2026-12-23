// 금액을 크게 적는 칸. 숫자만 받아서 세 자리마다 쉼표를 찍어 보여 준다.
import { formatWon } from "@planny/core/format";
import { useRef, type ComponentRef } from "react";
import { Pressable, StyleSheet, TextInput, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { DisplayText } from "@/components/DisplayText";
import { useAppTheme } from "@/theme/ThemeProvider";
import { DISPLAY_FONT } from "@/theme/typography";

export interface AmountInputProps extends Omit<TextInputProps, "value" | "onChangeText" | "style"> {
  /** 숫자만 있는 글자. 비어 있으면 아직 적지 않은 것이다 */
  value: string;
  onChangeValue: (digits: string) => void;
  style?: StyleProp<ViewStyle>;
}

/** 1억 원까지 적을 수 있게 숫자 아홉 자리만 받는다 */
const MAX_DIGITS = 9;

export function AmountInput({ value, onChangeValue, style, ...rest }: AmountInputProps) {
  const { colors } = useAppTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const text = value === "" ? "" : formatWon(Number(value)).slice(0, -1);
  // 칸보다 길어질 만큼 큰 금액은 글자를 줄인다
  const size = text.length > 9 ? 26 : 34;
  return (
    <Pressable
      accessible={false}
      onPress={() => input.current?.focus()}
      style={[styles.box, { backgroundColor: colors["surface-2"] }, style]}
    >
      <TextInput
        ref={input}
        value={text}
        onChangeText={(next) => onChangeValue(next.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, MAX_DIGITS))}
        keyboardType="number-pad"
        placeholder="0"
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={1.2}
        style={[styles.input, { color: colors.ink, fontSize: size }]}
        {...rest}
      />
      <DisplayText size={26}>원</DisplayText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 68, borderRadius: 10, paddingHorizontal: 16 },
  input: { flex: 1, minHeight: 60, paddingVertical: 0, textAlign: "right", fontFamily: DISPLAY_FONT },
});

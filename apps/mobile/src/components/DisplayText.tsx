// 큰 금액과 짧은 문장용 글자. 칸보다 길면 한 줄을 지키면서 글자를 줄인다.
import { Text, type TextProps } from "react-native";
import { useAppTheme } from "@/theme/ThemeProvider";
import type { ThemeColors } from "@/theme/colors";
import { DISPLAY_FONT } from "@/theme/typography";

export interface DisplayTextProps extends TextProps {
  size?: number;
  tone?: keyof Pick<ThemeColors, "ink" | "primary" | "critical" | "on-primary">;
}

export function DisplayText({ size = 40, tone = "ink", style, ...rest }: DisplayTextProps) {
  const { colors } = useAppTheme();
  return (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.5}
      maxFontSizeMultiplier={1.2}
      style={[
        { fontFamily: DISPLAY_FONT, color: colors[tone], fontSize: size, lineHeight: Math.round(size * 1.2) },
        style,
      ]}
      {...rest}
    />
  );
}

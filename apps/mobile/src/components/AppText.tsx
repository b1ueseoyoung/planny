import { Text, type TextProps } from "react-native";
import { useAppTheme } from "@/theme/ThemeProvider";
import type { ThemeColors } from "@/theme/colors";
import { FONTS, type FontWeightName } from "@/theme/typography";

type TextColorToken = keyof Pick<
  ThemeColors,
  | "ink"
  | "ink-2"
  | "muted"
  | "primary"
  | "on-primary"
  | "ai"
  | "flame-text"
  | "on-accent"
  | "good"
  | "warning"
  | "critical"
>;

export interface AppTextProps extends TextProps {
  weight?: FontWeightName;
  tone?: TextColorToken;
  size?: number;
}

export function AppText({ weight = "regular", tone = "ink", size = 15, style, ...rest }: AppTextProps) {
  const { colors } = useAppTheme();
  return (
    <Text
      style={[
        {
          fontFamily: FONTS[weight],
          color: colors[tone],
          fontSize: size,
        },
        style,
      ]}
      {...rest}
    />
  );
}

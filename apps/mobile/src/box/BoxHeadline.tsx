// 상자 위 문구. 금액과 치킨에 빗댄 말을 번갈아 보여 준다. 누르면 바로 넘어간다.
import type { BoxMessage } from "@planny/core/month-box";
import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, useAnimatedValue, View } from "react-native";
import { AppText } from "@/components/AppText";
import { DisplayText } from "@/components/DisplayText";
import { useAppTheme } from "@/theme/ThemeProvider";

export interface BoxHeadlineProps {
  messages: BoxMessage[];
  index: number;
  onNext: () => void;
  over: boolean;
}

export function BoxHeadline({ messages, index, onNext, over }: BoxHeadlineProps) {
  const { colors } = useAppTheme();
  const opacity = useAnimatedValue(1);
  const [shown, setShown] = useState(index);
  const target = useRef(index);

  // 앞 문구가 다 사라진 뒤에 다음 문구가 나온다
  useEffect(() => {
    if (target.current === index) return;
    target.current = index;
    Animated.timing(opacity, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
      setShown(target.current);
      Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    });
  }, [index, opacity]);

  const message = messages[Math.min(shown, messages.length - 1)];
  const many = messages.length > 1;

  return (
    <Pressable
      onPress={onNext}
      disabled={!many}
      accessibilityRole={many ? "button" : "text"}
      accessibilityLabel={messages.map((m) => `${m.lead} ${m.main}`).join(". ")}
      style={styles.wrap}
    >
      <Animated.View
        style={{
          opacity,
          transform: [{ translateY: opacity.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
        }}
      >
        <AppText weight="bold" size={18} maxFontSizeMultiplier={1.2}>
          {message.lead}
        </AppText>
        <DisplayText size={44} tone={over && shown === 0 ? "critical" : "ink"} style={styles.main}>
          {message.main}
        </DisplayText>
      </Animated.View>
      <View style={styles.dots}>
        {many &&
          messages.map((m, i) => (
            <View key={m.main} style={[styles.dot, { backgroundColor: i === index ? colors.ink : colors.muted }, i !== index && styles.off]} />
          ))}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // 예산을 넘긴 물건이 선 위로 올라와도 문구가 늘 앞에 보이게 한다
  wrap: { paddingHorizontal: 22, paddingTop: 12, zIndex: 1 },
  main: { marginTop: 2 },
  dots: { flexDirection: "row", justifyContent: "flex-end", gap: 7, height: 7, marginTop: 6, marginBottom: 14 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  off: { opacity: 0.5 },
});

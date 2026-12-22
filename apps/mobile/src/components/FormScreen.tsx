// 입력칸이 있는 화면의 틀. 키보드가 올라오면 그만큼 화면을 줄여, 누른 입력칸과 맨 아래 버튼이 가려지지 않게 한다.
import { useRef, useState, type ComponentRef } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
  type ScrollViewProps,
} from "react-native";
import { useAppTheme } from "@/theme/ThemeProvider";

/** 입력칸과 키보드 사이에 남겨 두는 틈 */
const GAP = 10;

/** 안드로이드의 measureInWindow는 상태 표시줄을 뺀 위치를, 키보드 이벤트는 화면 맨 위부터 잰 위치를 준다 */
const STATUS_BAR = Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0;

export function FormScreen({ children, ...rest }: ScrollViewProps) {
  const { colors } = useAppTheme();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [top, setTop] = useState(0);

  return (
    <View
      ref={frame}
      style={[styles.fill, { backgroundColor: colors.page }]}
      // 위에 제목 띠가 있는 화면은 그 높이만큼 더 줄여야 아래쪽이 키보드 뒤에 남지 않는다
      onLayout={() => frame.current?.measureInWindow((_x, y) => setTop(y + STATUS_BAR))}
    >
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={top + GAP} style={styles.fill}>
        <ScrollView keyboardShouldPersistTaps="handled" {...rest}>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

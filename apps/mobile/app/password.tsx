// 비밀번호 바꾸기. 비밀번호를 찾는 기능이 없어서 잘못 적지 않게 새 비밀번호를 두 번 받는다.
import { useAppData } from "@planny/store";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { AppText } from "@/components/AppText";
import { FormScreen } from "@/components/FormScreen";
import { Field, Input, WideButton } from "@/components/form";

const MIN_LENGTH = 8;

export default function PasswordScreen() {
  const { auth } = useAppData();
  const router = useRouter();

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeated, setRepeated] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = (set: (value: string) => void) => (text: string) => {
    setError(null);
    set(text);
  };

  const handleSubmit = async () => {
    if (next.length < MIN_LENGTH) {
      setError("새 비밀번호는 8자 이상이에요");
      return;
    }
    if (next !== repeated) {
      setError("새 비밀번호 두 개가 서로 달라요");
      return;
    }
    setSubmitting(true);
    setError(null);
    const result = await auth.changePassword(current, next);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error ?? "비밀번호를 바꾸지 못했어요");
      return;
    }
    router.back();
    Alert.alert("비밀번호를 바꿨어요", "다른 기기에서는 새 비밀번호로 다시 로그인해 주세요.", [{ text: "확인" }]);
  };

  return (
    <FormScreen contentContainerStyle={styles.content}>
      <View>
        <AppText weight="bold" size={28} style={styles.title}>
          비밀번호 바꾸기
        </AppText>
        <AppText size={16} tone="ink-2" style={styles.lead}>
          바꾸면 다른 기기에서는 로그아웃돼요. 이 휴대폰은 그대로 쓸 수 있어요
        </AppText>
      </View>

      <PasswordField label="지금 비밀번호" saved value={current} onChange={edit(setCurrent)} />
      <PasswordField label="새 비밀번호 (8자 이상)" value={next} onChange={edit(setNext)} />
      <PasswordField label="새 비밀번호 한 번 더" value={repeated} onChange={edit(setRepeated)} />

      {error && (
        <AppText weight="medium" size={15} tone="critical" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
      <WideButton
        label={submitting ? "바꾸고 있어요" : "바꾸기"}
        disabled={submitting || !current || !next || !repeated}
        onPress={() => void handleSubmit()}
      />
    </FormScreen>
  );
}

function PasswordField({
  label,
  saved = false,
  value,
  onChange,
}: {
  label: string;
  /** 이미 쓰고 있는 비밀번호인지. 비밀번호 관리자가 채워 줄지 새로 만들어 줄지 정한다 */
  saved?: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <Input
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
        secureTextEntry
        maxLength={128}
        autoCapitalize="none"
        autoComplete={saved ? "current-password" : "new-password"}
        textContentType={saved ? "password" : "newPassword"}
      />
    </Field>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 32, gap: 16 },
  title: { lineHeight: 36, marginBottom: 4 },
  lead: { lineHeight: 22 },
});

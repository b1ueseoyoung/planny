import { useAppData } from "@planny/store";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from "react-native";
import { AppText } from "@/components/AppText";
import { useAppTheme } from "@/theme/ThemeProvider";
import { FONTS } from "@/theme/typography";

type AuthMode = "login" | "signup";

export default function AuthScreen() {
  const { auth } = useAppData();
  const { colors } = useAppTheme();
  const router = useRouter();

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userName, setUserName] = useState("");
  const [uploadLocal, setUploadLocal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    // 가입할 때는 지금 기기에 적어 둔 기록을 올리는 편이 자연스럽고, 로그인할 때는 서버 기록을 불러오는 편이 안전하다.
    setUploadLocal(next === "signup");
  };

  const handleSubmit = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("올바른 이메일 주소를 입력해 주세요.");
      return;
    }
    if (password.length < 8) {
      setError("비밀번호는 8자 이상으로 입력해 주세요.");
      return;
    }

    setSubmitting(true);
    setError(null);
    const result =
      mode === "login"
        ? await auth.login(trimmedEmail, password, uploadLocal)
        : await auth.signup(trimmedEmail, password, userName.trim() || undefined, uploadLocal);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error ?? "요청을 처리하지 못했어요.");
      return;
    }

    router.back();
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.page }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.segment, { backgroundColor: colors["surface-2"] }]}>
          {(["login", "signup"] as const).map((item) => {
            const active = mode === item;
            return (
              <Pressable
                key={item}
                onPress={() => switchMode(item)}
                style={[styles.segmentItem, active && { backgroundColor: colors["primary-fill"] }]}
              >
                <AppText weight={active ? "semibold" : "medium"} size={14} tone={active ? "on-primary" : "ink-2"}>
                  {item === "login" ? "로그인" : "회원가입"}
                </AppText>
              </Pressable>
            );
          })}
        </View>

        {!auth.serverConfigured && (
          <View style={[styles.noticeCard, { backgroundColor: colors["surface-2"], borderColor: colors.line }]}>
            <AppText weight="semibold" size={14} tone="warning">
              API 서버 주소가 아직 설정되지 않았어요
            </AppText>
            <AppText size={13} tone="ink-2" style={styles.body}>
              EXPO_PUBLIC_API_URL에 Spring 서버 주소를 넣으면 로그인과 기기 간 동기화를 쓸 수 있어요.
              로그인 없이도 모든 기록은 이 기기(SQLite)에 저장돼요.
            </AppText>
          </View>
        )}

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <View style={styles.field}>
            <AppText weight="medium" size={13} tone="ink-2">
              이메일
            </AppText>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="name@example.com"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              style={[
                styles.input,
                {
                  backgroundColor: colors["surface-2"],
                  borderColor: colors.line,
                  color: colors.ink,
                },
              ]}
            />
          </View>

          <View style={styles.field}>
            <AppText weight="medium" size={13} tone="ink-2">
              비밀번호 (8자 이상)
            </AppText>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="비밀번호 입력"
              placeholderTextColor={colors.muted}
              secureTextEntry
              autoCapitalize="none"
              textContentType={mode === "login" ? "password" : "newPassword"}
              style={[
                styles.input,
                {
                  backgroundColor: colors["surface-2"],
                  borderColor: colors.line,
                  color: colors.ink,
                },
              ]}
            />
          </View>

          {mode === "signup" && (
            <View style={styles.field}>
              <AppText weight="medium" size={13} tone="ink-2">
                이름 (선택)
              </AppText>
              <TextInput
                value={userName}
                onChangeText={setUserName}
                placeholder="예: 서영"
                placeholderTextColor={colors.muted}
                maxLength={20}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors["surface-2"],
                    borderColor: colors.line,
                    color: colors.ink,
                  },
                ]}
              />
            </View>
          )}

          <View style={styles.switchRow}>
            <View style={styles.switchCopy}>
              <AppText weight="medium" size={14}>
                이 기기의 기록을 서버에 올리기
              </AppText>
              <AppText size={12} tone="muted">
                {uploadLocal
                  ? "지금 이 기기의 일정·지출을 계정 데이터로 저장해요."
                  : "서버에 저장된 계정 데이터를 이 기기로 불러와요."}
              </AppText>
            </View>
            <Switch
              value={uploadLocal}
              onValueChange={setUploadLocal}
              trackColor={{ false: colors["surface-2"], true: colors["primary-fill"] }}
              thumbColor={colors["on-primary"]}
            />
          </View>

          {error && (
            <AppText size={13} tone="critical">
              {error}
            </AppText>
          )}

          <Pressable
            disabled={submitting || !auth.serverConfigured}
            onPress={() => void handleSubmit()}
            style={[
              styles.submitButton,
              {
                backgroundColor:
                  submitting || !auth.serverConfigured ? colors["surface-2"] : colors["primary-fill"],
              },
            ]}
          >
            {submitting ? (
              <ActivityIndicator color={colors["on-primary"]} />
            ) : (
              <AppText
                weight="semibold"
                size={15}
                tone={submitting || !auth.serverConfigured ? "muted" : "on-primary"}
              >
                {mode === "login" ? "로그인" : "회원가입"}
              </AppText>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 16,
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
  noticeCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  field: {
    gap: 6,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: FONTS.regular,
    fontSize: 15,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: 4,
  },
  switchCopy: {
    flex: 1,
    gap: 2,
  },
  body: {
    lineHeight: 20,
  },
  submitButton: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
});

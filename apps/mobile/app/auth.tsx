// 로그인과 계정 만들기. 이 휴대폰에 적은 기록과 계정의 기록 중 무엇을 남길지 미리 고르게 한다.
import { Ionicons } from "@expo/vector-icons";
import type { BoxObject } from "@planny/core/month-box";
import { resolveUploadLocal, type AuthMode } from "@planny/core/session-reset";
import { useAppData } from "@planny/store";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ObjectImage } from "@/box/ObjectImage";
import { AppText } from "@/components/AppText";
import { DashedLine } from "@/components/DashedLine";
import { FormScreen } from "@/components/FormScreen";
import { Field, Input, WideButton } from "@/components/form";
import { useAppTheme } from "@/theme/ThemeProvider";

/** 상자에 쌓인 물건처럼 점선 위에 나란히 놓는 그림 */
const OBJECTS: BoxObject[] = ["coffee", "stew", "bus", "cake", "ticket", "chicken"];

const MODE_LABEL: Record<AuthMode, string> = { login: "로그인", signup: "계정 만들기" };

export default function AuthScreen() {
  const { data, auth } = useAppData();
  const { colors } = useAppTheme();
  const router = useRouter();

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userName, setUserName] = useState(data.userName !== "나" ? data.userName : "");
  // 직접 고르기 전(null)에는 로그인이면 계정의 기록, 계정 만들기면 이 휴대폰의 기록을 남긴다
  const [uploadChoice, setUploadChoice] = useState<boolean | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recordText = recordCount(data.transactions.length, data.events.length);
  // 남길 기록이 없으면 고를 것도 없다. 빈 기록으로 계정을 덮어쓰는 일도 막는다
  const uploadLocal = resolveUploadLocal(recordText ? uploadChoice : null, mode);

  const handleSubmit = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail.includes("@")) {
      setError("이메일 주소를 확인해 주세요");
      return;
    }
    if (password.length < 8) {
      setError("비밀번호는 8자 이상이에요");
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
      setError(result.error ?? "요청을 처리하지 못했어요");
      return;
    }
    router.back();
  };

  return (
    <FormScreen contentContainerStyle={styles.content}>
      <View>
        <View style={styles.modes}>
          {(["login", "signup"] as const).map((item) => (
            <Pressable
              key={item}
              onPress={() => {
                setMode(item);
                // 계정 만들기에서 고른 '이 휴대폰의 기록'이 로그인까지 따라가 계정의 기록을 덮어쓰지 않게 한다
                setUploadChoice(null);
                setError(null);
              }}
              hitSlop={8}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === item }}
            >
              <AppText weight="bold" size={28} tone={mode === item ? "ink" : "muted"} style={styles.title}>
                {MODE_LABEL[item]}
              </AppText>
            </Pressable>
          ))}
        </View>
        <AppText size={16} tone="ink-2" style={styles.lead}>
          다른 휴대폰에서도 같은 상자를 볼 수 있고, 일정에 얼마나 들지 AI가 예상해 드려요
        </AppText>
      </View>
      <View style={styles.shelf}>
        <View style={styles.objects}>
          {OBJECTS.map((object) => (
            <ObjectImage key={object} object={object} size={54} square={false} />
          ))}
        </View>
        <DashedLine color={colors["ink-2"]} />
      </View>

      {!auth.serverConfigured && (
        <View style={[styles.notice, { backgroundColor: colors["surface-2"] }]}>
          <AppText weight="bold" size={16}>
            지금은 로그인할 수 없어요
          </AppText>
          <AppText size={15} tone="ink-2" style={styles.lead}>
            적은 기록은 이 휴대폰에 그대로 저장돼요
          </AppText>
          {__DEV__ && (
            <AppText size={14} tone="muted">
              개발 중에만 보여요: EXPO_PUBLIC_API_URL에 서버 주소를 넣어 주세요
            </AppText>
          )}
        </View>
      )}

      <Field label="이메일">
        <Input
          value={email}
          onChangeText={(text) => {
            setError(null);
            setEmail(text);
          }}
          placeholder="name@example.com"
          accessibilityLabel="이메일"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
        />
      </Field>

      <Field label={mode === "login" ? "비밀번호" : "비밀번호 (8자 이상)"}>
        <Input
          value={password}
          onChangeText={(text) => {
            setError(null);
            setPassword(text);
          }}
          accessibilityLabel="비밀번호"
          secureTextEntry
          autoCapitalize="none"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          textContentType={mode === "login" ? "password" : "newPassword"}
        />
      </Field>

      {mode === "signup" && (
        <Field label="이름 (선택)">
          <Input
            value={userName}
            onChangeText={setUserName}
            placeholder="예: 서영"
            accessibilityLabel="이름"
            maxLength={20}
          />
        </Field>
      )}

      {recordText && (
        <View style={styles.choices} accessibilityRole="radiogroup">
          <AppText weight="bold" size={18}>
            어떤 기록을 남길까요?
          </AppText>
          {choicesFor(mode, recordText).map((choice) => (
            <RecordChoice
              key={choice.title}
              {...choice}
              active={uploadLocal === choice.upload}
              onPress={() => setUploadChoice(choice.upload)}
            />
          ))}
        </View>
      )}

      {error && (
        <AppText weight="medium" size={15} tone="critical" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      )}
      <WideButton
        label={submitting ? "확인하고 있어요" : MODE_LABEL[mode]}
        disabled={submitting || !auth.serverConfigured}
        onPress={() => void handleSubmit()}
      />
    </FormScreen>
  );
}

interface RecordChoiceText {
  upload: boolean;
  title: string;
  /** 고르면 기록이 어떻게 되는지 */
  detail: string;
}

/** 고르는 순서는 기본으로 골라 둔 것이 먼저다 */
function choicesFor(mode: AuthMode, recordText: string): RecordChoiceText[] {
  if (mode === "signup") {
    return [
      { upload: true, title: "이 휴대폰의 기록", detail: `${recordText}를 새 계정에 저장해요` },
      { upload: false, title: "빈 상자로 새로 시작", detail: `이 휴대폰에 적은 ${recordText}는 지워져요` },
    ];
  }
  return [
    { upload: false, title: "계정에 있던 기록", detail: `이 휴대폰에 적은 ${recordText}는 지워져요` },
    { upload: true, title: "이 휴대폰의 기록", detail: "계정에 있던 기록은 모두 지워져요" },
  ];
}

/** "지출 43개와 일정 4개". 적은 것이 없으면 null */
function recordCount(transactions: number, events: number): string | null {
  const parts = [transactions > 0 && `지출 ${transactions}개`, events > 0 && `일정 ${events}개`].filter(Boolean);
  return parts.length > 0 ? parts.join("와 ") : null;
}

function RecordChoice({
  title,
  detail,
  active,
  onPress,
}: RecordChoiceText & { active: boolean; onPress: () => void }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      style={styles.choice}
    >
      <Ionicons
        name={active ? "radio-button-on" : "radio-button-off"}
        size={24}
        color={active ? colors.ink : colors.muted}
      />
      <View style={styles.choiceText}>
        <AppText weight={active ? "bold" : "medium"} size={16}>
          {title}
        </AppText>
        <AppText size={15} tone="ink-2" style={styles.lead}>
          {detail}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 32, gap: 16 },
  modes: { flexDirection: "row", gap: 18, marginBottom: 4 },
  title: { lineHeight: 36 },
  lead: { lineHeight: 22 },
  // 점선은 화면 끝까지 긋는다
  shelf: { marginHorizontal: -22 },
  objects: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingHorizontal: 22 },
  notice: { borderRadius: 10, padding: 16, gap: 3 },
  choices: { marginTop: 6, gap: 14 },
  choice: { flexDirection: "row", gap: 12 },
  choiceText: { flex: 1, gap: 1 },
});

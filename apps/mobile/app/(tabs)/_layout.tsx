import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/theme/ThemeProvider";
import { FONTS } from "@/theme/typography";

const TABS = [
  { name: "index", title: "상자" },
  { name: "calendar", title: "달력" },
  { name: "add", title: "일정 넣기" },
  { name: "settings", title: "설정" },
] as const;

export default function TabsLayout() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.page },
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.page,
          borderTopWidth: 0,
          elevation: 0,
          height: 50 + Math.max(insets.bottom, 8),
          paddingBottom: Math.max(insets.bottom, 8),
        },
        // 그림 없이 글자만 쓴다. 물건 그림이 가득한 화면이라 아이콘까지 있으면 눈이 갈 곳이 없다
        tabBarIconStyle: { display: "none" },
        tabBarLabelStyle: { fontFamily: FONTS.bold, fontSize: 15, lineHeight: 22 },
        tabBarLabelPosition: "beside-icon",
      }}
    >
      {TABS.map(({ name, title }) => (
        <Tabs.Screen key={name} name={name} options={{ title }} />
      ))}
    </Tabs>
  );
}

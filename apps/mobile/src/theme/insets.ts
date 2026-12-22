import { initialWindowMetrics } from "react-native-safe-area-context";

/** 화면 맨 아래 안전 여백. useSafeAreaInsets는 안드로이드에서 키보드가 뜨면 키보드 높이까지 더해서 준다 */
export const BOTTOM_INSET = initialWindowMetrics?.insets.bottom ?? 0;

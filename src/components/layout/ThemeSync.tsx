"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { applyTheme, readThemePreference } from "@/lib/theme";

/**
 * 저장된 테마를 <html>과 theme-color 메타 태그에 적용하고, '시스템'이면 기기 설정이 바뀔 때 따라간다.
 * 개발 모드(Strict Mode)나 페이지 이동 뒤에도 테마와 상단 바 색이 유지되도록 다시 맞춘다.
 */
export function ThemeSync() {
  const pathname = usePathname();

  useLayoutEffect(() => {
    applyTheme(readThemePreference());
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      if (readThemePreference() === "system") applyTheme("system");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [pathname]);

  return null;
}

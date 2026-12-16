import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Planny — AI 미래 소비 캘린더",
    short_name: "Planny",
    description: "일정을 넣으면 AI가 예상 지출과 이번 달 예산에 미치는 영향을 알려주는 미래 소비 캘린더",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    lang: "ko",
    background_color: "#0f1115",
    theme_color: "#6c5ce7",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}

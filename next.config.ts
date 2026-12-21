import path from "node:path";
import type { NextConfig } from "next";
import { buildSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // 컨테이너 배포 시 필요한 런타임 파일만 .next/standalone에 묶어 이미지 크기를 줄인다
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: buildSecurityHeaders(process.env.NODE_ENV !== "production") }];
  },
  // 공용 패키지는 빌드하지 않은 TypeScript라서 Next가 같이 변환한다
  transpilePackages: ["@planny/core"],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    // 상위 폴더(홈 등)에 있는 다른 package-lock.json을 프로젝트 루트로 착각하지 않도록 고정
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

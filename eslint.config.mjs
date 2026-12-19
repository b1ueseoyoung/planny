import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // 앱과 같이 쓸 스토어라서 브라우저 기능을 직접 쓰지 않는다. 필요한 기능은 platform으로 받는다
    files: ["src/lib/store.tsx"],
    rules: {
      "no-restricted-globals": ["error", "window", "document", "localStorage", "fetch", "crypto", "navigator"],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 모바일 앱은 자체 ESLint 설정(eslint-config-expo)으로 검사한다
    "apps/**",
  ]),
]);

export default eslintConfig;

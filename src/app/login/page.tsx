import type { Metadata } from "next";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { AuthScreen } from "@/components/auth/AuthScreen";

export const metadata: Metadata = {
  title: "로그인 · 회원가입",
};

export default function LoginPage() {
  return (
    <ClientOnly>
      <AuthScreen />
    </ClientOnly>
  );
}

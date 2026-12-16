import type { Metadata } from "next";
import { ClientOnly } from "@/components/layout/ClientOnly";
import { ChatScreen } from "@/components/chat/ChatScreen";

export const metadata: Metadata = {
  title: "AI 질문",
};

export default function ChatPage() {
  return (
    <ClientOnly>
      <ChatScreen />
    </ClientOnly>
  );
}

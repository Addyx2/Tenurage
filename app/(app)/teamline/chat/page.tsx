import { MessagesSquare } from "lucide-react";

import { EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";

import { ChatList } from "./ChatList";

export const metadata = { title: "Chat" };
export const dynamic = "force-dynamic";

export default async function ChatPage() {
  const user = await requireUser();
  return (
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[320px_1fr]">
      <ChatList user={user} />
      <div className="hidden lg:block"><EmptyState icon={MessagesSquare} title="Choose a chat" description="Everyone reaches the whole office. Other chats can only be read by the people in them." /></div>
    </div>
  );
}

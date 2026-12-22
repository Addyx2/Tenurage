import { ChatPage } from "@/components/swarmp/ChatPage";
import { modelChoices } from "@/lib/ai";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { chatList } from "@/lib/swarmp/chat";

export const metadata = { title: ASSISTANT };
export const dynamic = "force-dynamic";

export default async function SwarmpPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const { q } = await searchParams;
  return <ChatPage name={user.firstName} models={modelChoices().map(({ key, name, note }) => ({ key, name, note }))} past={await chatList(user)} draft={q ?? ""} />;
}

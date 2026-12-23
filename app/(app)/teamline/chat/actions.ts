"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";
import { addToGroup, createGroup, leaveGroup, markChatRead, openDirect, sendMessage } from "@/lib/teamline/chat";

const ids = (form: FormData) => form.getAll("people").map(String).filter(Boolean);

export async function sendChatAction(chatId: string, body: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const r = await sendMessage(user.agencyId, user.id, String(chatId), String(body));
  if (!r.ok) return { error: `${r.error}.` };
  revalidatePath("/", "layout");
  return {};
}

export async function chatSeenAction(chatId: string, upTo: string): Promise<void> {
  const user = await requireUser();
  const at = new Date(String(upTo));
  if (Number.isNaN(at.getTime()) || at.getTime() > Date.now()) return;
  await markChatRead(user, String(chatId), at);
  revalidatePath("/", "layout");
}

/** One person opens the chat with them; more, or a name, makes a group. */
export async function startChatAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const people = ids(form);
  const name = String(form.get("name") ?? "").trim();
  const chatId = people.length === 1 && !name ? await openDirect(user, people[0]!) : await createGroup(user, name, people);
  redirect(chatId ? `/teamline/chat/${chatId}` : `/teamline/chat/new?error=${encodeURIComponent("Choose who to chat with.")}`);
}

export async function addPeopleAction(form: FormData): Promise<void> {
  const user = await requireUser();
  const chatId = String(form.get("chatId") ?? "");
  await addToGroup(user, chatId, ids(form));
  revalidatePath(`/teamline/chat/${chatId}`);
  redirect(`/teamline/chat/${chatId}`);
}

export async function leaveChatAction(form: FormData): Promise<void> {
  const user = await requireUser();
  await leaveGroup(user, String(form.get("chatId") ?? ""));
  revalidatePath("/", "layout");
  redirect("/teamline/chat");
}

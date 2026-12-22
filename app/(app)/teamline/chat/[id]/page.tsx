import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readChat } from "@/lib/teamline/chat";
import { addDays, londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";

import { ChatSeen } from "../../Seen";
import { addPeopleAction, leaveChatAction } from "../actions";
import { ChatComposer } from "../ChatComposer";
import { ChatList } from "../ChatList";
import { Messages } from "../Messages";
import { PeoplePicker } from "../PeoplePicker";

export const metadata = { title: "Chat" };
export const dynamic = "force-dynamic";

const TZ = "Europe/London";
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const longDay = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const PAGE = 100;

const dayLabel = (at: Date) => {
  const day = londonDay(at);
  const today = londonDay();
  return day === today ? "Today" : day === addDays(today, -1) ? "Yesterday" : longDay.format(at);
};

export default async function ConversationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ n?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const take = Math.min(2000, Math.max(PAGE, Number((await searchParams).n) || PAGE));
  const chat = await readChat(user, id, take);
  if (!chat) notFound();
  const group = chat.kind === "group";
  const others = group ? await prisma.user.findMany({ where: { agencyId: user.agencyId, deactivatedAt: null, id: { notIn: chat.people.map((p) => p.id) } }, orderBy: { firstName: "asc" }, select: { id: true, firstName: true, lastName: true } }) : [];
  const last = chat.messages.at(-1);

  return (
    <div className="mt-6 grid items-start gap-6 lg:grid-cols-[320px_1fr]">
      <ChatList user={user} current={chat.id} />
      <section aria-label={chat.title} className="min-w-0">
        {last ? <ChatSeen chatId={chat.id} upTo={last.at.toISOString()} /> : null}
        <Link href="/teamline/chat" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 lg:hidden"><ArrowLeft className="h-4 w-4" /> All chats</Link>
        <div className="rounded-card border border-line bg-white">
          <header className="border-b border-slate-100 px-4 py-3">
            <h2 className="truncate text-[15px] font-semibold">{chat.title}</h2>
            {group ? (
              <details className="text-sm text-slate-500">
                <summary className="cursor-pointer truncate hover:text-slate-900">{chat.people.map((p) => (p.id === user.id ? "You" : p.firstName)).join(", ")}</summary>
                <div className="mt-3 space-y-4 pb-2">
                  {others.length ? (
                    <form action={addPeopleAction} className="space-y-3">
                      <input type="hidden" name="chatId" value={chat.id} />
                      <PeoplePicker people={others} />
                      <p>They&apos;ll be able to read what&apos;s already been said.</p>
                      <button className={cn(subtleButtonClass, "py-1.5")}>Add to the group</button>
                    </form>
                  ) : null}
                  <form action={leaveChatAction}><input type="hidden" name="chatId" value={chat.id} /><button className="text-red-700 hover:underline">Leave the group</button></form>
                </div>
              </details>
            ) : <p className="text-sm text-slate-500">{chat.kind === "everyone" ? `The whole office, ${chat.people.length === 1 ? "just you so far" : `${chat.people.length} people`}` : "Only the two of you can read this"}</p>}
          </header>
          <Messages last={last?.id ?? ""} lastIsMine={last?.mine ?? false}>
            {chat.more ? <p className="mb-4 text-center"><Link href={`/teamline/chat/${chat.id}?n=${take + PAGE}`} scroll={false} className="text-sm text-slate-500 underline hover:text-slate-900">Earlier messages</Link></p> : null}
            {chat.messages.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">Nothing said yet.</p> : null}
            <ul>
              {chat.messages.map((m, i) => {
                const prev = chat.messages[i - 1];
                const newDay = !prev || londonDay(prev.at) !== londonDay(m.at);
                const follows = !newDay && prev.userId === m.userId && prev.by === m.by && m.at.getTime() - prev.at.getTime() < 5 * 60_000;
                return (
                  <li key={m.id} className={follows ? "mt-0.5" : "mt-3 first:mt-0"}>
                    {newDay ? <p className="py-3 text-center text-xs text-slate-500">{dayLabel(m.at)}</p> : null}
                    <div className={cn("flex flex-col", m.mine ? "items-end" : "items-start")}>
                      {follows ? null : <p className="mb-1 px-1 text-xs text-slate-500">{m.mine ? <span className="sr-only">You </span> : <span className={cn("font-medium", m.bySwarmp ? "text-ai-500" : "text-slate-700")}>{m.bySwarmp ? ASSISTANT : m.by} </span>}<time dateTime={m.at.toISOString()}>{hm.format(m.at)}</time></p>}
                      <p className={cn("max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] md:max-w-[70%]", m.mine ? "bg-slate-900 text-white" : m.bySwarmp ? "bg-ai-50" : "bg-slate-100")}><Linked text={m.body} /></p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Messages>
          {chat.closed ? <p className="border-t border-slate-100 px-4 py-4 text-sm text-slate-500">{chat.title} can&apos;t sign in any more.</p> : <ChatComposer key={chat.id} chatId={chat.id} to={chat.kind === "direct" ? (chat.people.find((p) => p.id !== user.id) ?? { firstName: chat.title }).firstName : chat.kind === "everyone" ? "everyone" : chat.title} />}
        </div>
      </section>
    </div>
  );
}

/** Web addresses in a message can be pressed. */
function Linked({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)'\]])/g).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer" className="break-all underline">{part}</a> : part));
}

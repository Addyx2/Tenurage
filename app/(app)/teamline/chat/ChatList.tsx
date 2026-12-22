import Link from "next/link";
import { Megaphone, Plus, UsersRound } from "lucide-react";

import { Avatar } from "@/components/people";
import { subtleButtonClass } from "@/components/ui";
import { chatsFor, type ChatLine } from "@/lib/teamline/chat";
import { londonDay } from "@/lib/time";
import { cn } from "@/lib/utils";

const TZ = "Europe/London";
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short" });

/** This person's chats, the latest first. On phones it's its own screen; `current` hides it there. */
export async function ChatList({ user, current }: { user: { id: string; agencyId: string }; current?: string }) {
  const chats = await chatsFor(user);
  return (
    <section aria-label="Your chats" className={cn("min-w-0", current && "hidden lg:block")}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-[-0.01em]">Chat</h1>
        <Link href="/teamline/chat/new" className={cn(subtleButtonClass, "px-3 py-1.5 text-[13px]")}><Plus className="h-4 w-4" /> New chat</Link>
      </div>
      <ul className="space-y-0.5 lg:max-h-[calc(100dvh-15rem)] lg:overflow-y-auto">
        {chats.map((c) => (
          <li key={c.id}>
            <Link href={`/teamline/chat/${c.id}`} aria-current={c.id === current ? "page" : undefined} className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 transition", c.id === current ? "bg-slate-100" : "hover:bg-slate-50")}>
              <ChatIcon c={c} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className={cn("truncate text-[15px]", c.unread ? "font-semibold" : "font-medium")}>{c.title}</span>
                  {c.last ? <time dateTime={c.last.at.toISOString()} className="shrink-0 text-xs text-slate-500">{londonDay(c.last.at) === londonDay() ? hm.format(c.last.at) : date.format(c.last.at)}</time> : null}
                </span>
                <span className="flex items-center justify-between gap-2">
                  <span className={cn("truncate text-sm", c.unread ? "text-slate-900" : "text-slate-500")}>{c.last ? `${c.last.mine ? "You: " : c.kind === "direct" ? "" : `${c.last.by}: `}${c.last.body}` : c.kind === "everyone" ? "The whole office" : "Nothing said yet"}</span>
                  {c.unread ? <span className="tabular shrink-0 rounded-full bg-slate-900 px-1.5 text-[11px] font-semibold leading-[18px] text-white">{c.unread > 99 ? "99+" : c.unread}<span className="sr-only"> unread</span></span> : null}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChatIcon({ c }: { c: ChatLine }) {
  if (c.kind === "direct") {
    const [first = "", ...rest] = c.title.split(" ");
    return <Avatar first={first} last={rest.at(-1) ?? ""} />;
  }
  const Icon = c.kind === "everyone" ? Megaphone : UsersRound;
  return <span aria-hidden="true" className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700"><Icon className="h-[18px] w-[18px]" /></span>;
}

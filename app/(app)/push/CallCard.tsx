import type { PushCall } from "@prisma/client";
import { Phone } from "lucide-react";

import { Badge } from "@/components/ui";

const STATUS: Record<string, { label: string; tone: "green" | "amber" | "slate" | "red" }> = {
  HEARD: { label: "Heard it", tone: "green" },
  UNHEARD: { label: "Answered, didn't listen", tone: "amber" },
  NO_ANSWER: { label: "No answer", tone: "amber" },
  FAILED: { label: "Didn't go through", tone: "red" },
};
/** A call lasts half an hour at most: after that, the phone network never said how it ended. */
const LOST_MS = 35 * 60_000;

export function CallBadge({ call }: { call: Pick<PushCall, "status" | "createdAt" | "endedAt"> }) {
  const s = STATUS[call.status] ?? (Date.now() - call.createdAt.getTime() > LOST_MS || call.endedAt ? { label: "Not known", tone: "slate" as const } : { label: "Ringing", tone: "slate" as const });
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** One call in a conversation: what was said, how it went and what they answered. */
export function CallCard({ call, who, by, when }: { call: PushCall; who: string; by: string | null; when: string }) {
  return (
    <div className="flex justify-end">
      <div className="w-full max-w-[80%] rounded-2xl border border-slate-200 px-3 py-2.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-xs font-medium text-slate-500"><Phone className="h-3.5 w-3.5" /> Call{by ? ` for ${by}` : ""}</span><CallBadge call={call} /></div>
        <p className="mt-1.5 whitespace-pre-wrap text-slate-900">{call.message}</p>
        {call.reply ? <p className="mt-2 border-l-2 border-slate-200 pl-2.5 text-slate-700">{who}: &ldquo;{call.reply}&rdquo;</p> : null}
        {call.putThroughAt ? <p className="mt-1.5 text-xs text-slate-500">Asked to be put through to the office.</p> : null}
        {call.textedAt ? <p className="mt-1.5 text-xs text-slate-500">Texted instead.</p> : null}
        {call.error?.startsWith("Not texted") ? <p className="mt-1.5 text-xs text-red-700">{call.error}</p> : null}
        <p className="mt-1 text-[10px] text-slate-400">{when}</p>
      </div>
    </div>
  );
}

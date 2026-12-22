import Link from "next/link";

import { buttonClass } from "@/components/ui";

import { PushTabs } from "./PushTabs";

export default function LinkbotLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">Swarmp Push</h1>
          <p className="mt-1 text-sm text-slate-500">Texts and calls people for you: your own team, anyone in the Directory, or any UK number. It also fills viewings, reminds people and asks how it went.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PushTabs />
          <Link href="/push/new" className={buttonClass}>Text or call someone</Link>
        </div>
      </div>
      {children}
    </>
  );
}

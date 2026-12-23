import { cookies } from "next/headers";
import Link from "next/link";
import { after } from "next/server";
import { LogOut } from "lucide-react";

import { AccountMenu, SideNav, TabBar } from "@/components/AppNav";
import { AskBot } from "@/components/AskBot";
import { TenurageMark, TenurageWordmark } from "@/components/Brand";
import { Copilot } from "@/components/swarmp/Copilot";
import { TeamlinePulse } from "@/components/TeamlinePulse";
import { modelChoices } from "@/lib/ai";
import { requireUser } from "@/lib/auth";
import { maybeTick } from "@/lib/linkbot/campaign";
import { NAV_COOKIE, readClosed } from "@/lib/nav";
import { hasFeature, standing } from "@/lib/plans/usage";
import { skillLine, skillsOn } from "@/lib/skills/store";
import { teamlinePulse } from "@/lib/teamline/pulse";

import { logoutAction } from "../login/actions";
import { leaveDemoAction } from "./demo/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [pulse, skills, ownSkills] = await Promise.all([teamlinePulse(user.id, user.agencyId), skillsOn(user.agencyId), hasFeature(user.agencyId, "skills")]);
  const owes = standing(user.agency);
  const waiting = { "/teamline/inbox": pulse.waiting };
  // Swarmp Push moves on (next waves, reminders, feedback) whenever the office is using Tenurage.
  after(() => maybeTick());
  const signOut = (
    <form action={logoutAction}>
      <button type="submit" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"><LogOut className="h-4 w-4" /> Sign out</button>
    </form>
  );
  return (
    <Copilot name={user.firstName} admin={user.role === "ADMIN"} ownSkills={ownSkills} skills={skills.map(skillLine)} models={modelChoices().map(({ key, name, note }) => ({ key, name, note }))} className="min-h-screen md:pl-16 lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-16 flex-col border-r border-line bg-white md:flex lg:w-60">
        <Link href="/today" aria-label="Tenurage, today" className="flex justify-center pb-6 pt-6 lg:justify-start lg:px-6"><span className="py-1 lg:hidden"><TenurageMark /></span><span className="hidden lg:block"><TenurageWordmark /></span></Link>
        <SideNav admin={user.role === "ADMIN"} waiting={waiting} closed={readClosed((await cookies()).get(NAV_COOKIE)?.value)} />
      </aside>
      {user.agency.demoForId ? (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-slate-900 px-4 py-2 text-[13px] text-white">
          <p><b className="font-medium">Demo.</b> Everything here is made up, and nothing is really sent.</p>
          <span className="flex gap-4"><Link href="/demo" className="underline">Start again</Link><form action={leaveDemoAction}><button className="underline">Leave</button></form></span>
        </div>
      ) : null}
      <header className="sticky top-0 z-20 border-b border-transparent bg-white/82 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1440px] items-center gap-4 px-4 py-3.5 md:px-10 md:py-4">
          <Link href="/today" aria-label="Tenurage, today" className="md:hidden"><TenurageWordmark /></Link>
          <div className="ml-auto flex items-center gap-3">
            <AskBot top />
            <AccountMenu initials={`${user.firstName.charAt(0)}${user.lastName.charAt(0)}`.toUpperCase()} name={`${user.firstName} ${user.lastName}`} agency={user.agency.name} admin={user.role === "ADMIN"} waiting={waiting} signOut={signOut} />
          </div>
        </div>
      </header>
      <main className="pb-tabbar mx-auto min-w-0 max-w-[1440px] px-4 has-[[data-chat]]:max-w-none has-[[data-chat]]:p-0! md:px-10 md:pb-20">
        {owes === "late" || owes === "none" ? <p role="status" className="mt-4 rounded-2xl bg-amber-50 px-5 py-3.5 text-sm leading-relaxed text-amber-900">{owes === "late" ? user.agency.payState === "past_due" ? "Your agency's last payment didn't go through." : "Your agency's plan isn't paid for this month yet." : "Your agency isn't paying for a plan, so Swarmp is resting and nothing new can be added. Everything here can still be read and downloaded."} {user.role === "ADMIN" ? <Link href="/accounts/billing" className="font-medium underline">Go to Billing</Link> : "Ask an admin to look at Billing."}</p> : null}
        {children}
      </main>
      <TabBar />
      <TeamlinePulse stamp={pulse.stamp} />
    </Copilot>
  );
}

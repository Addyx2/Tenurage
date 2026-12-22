import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Sparkles } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { aiButtonClass, Badge, Card, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { isSkillPage, SKILL_PAGES } from "@/lib/skills/ready-made";
import { allSkills, SKILL_LIMITS } from "@/lib/skills/store";

import { removeSkillAction, turnSkillAction } from "../actions";
import { SkillForm } from "../SkillForm";

export const metadata = { title: "Skill" };
export const dynamic = "force-dynamic";

export default async function SkillPage({ params, searchParams }: { params: Promise<{ skill: string }>; searchParams: Promise<{ edit?: string; remove?: string }> }) {
  const user = await requireUser();
  const { skill: key } = await params;
  const { edit, remove } = await searchParams;
  const s = (await allSkills(user.agencyId)).find((x) => x.key === key);
  if (!s) notFound();
  const admin = user.role === "ADMIN";
  const page = `/skills/${s.key}`;
  const editing = admin && !!edit;
  const pages = s.pages.filter(isSkillPage).map((p) => SKILL_PAGES[p]);
  return (
    <>
      <Link href={editing ? page : "/skills"} className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> {editing ? s.name : "Skills"}</Link>
      {editing ? (
        <>
          <PageTitle title="Change this skill" description={s.ready && !s.changed ? "This changes it for your agency only. You can put it back as it came at any time." : "This changes it for everyone in the agency."} />
          <SkillForm skill={s.key} initial={s} limits={SKILL_LIMITS} />
        </>
      ) : (
        <>
          <PageTitle
            title={s.name}
            description={s.about}
            actions={
              <>
                {admin ? <Link href={`${page}?edit=1`} className={subtleButtonClass}>Change it</Link> : null}
                {admin ? <form action={turnSkillAction}><input type="hidden" name="skill" value={s.key} /><input type="hidden" name="turn" value={s.on ? "off" : "on"} /><button className={subtleButtonClass}>Turn {s.on ? "off" : "on"}</button></form> : null}
                {s.on ? <Link href={`/swarmp?q=${encodeURIComponent(`Use the “${s.name}” skill. `)}`} className={aiButtonClass}><Sparkles className="h-4 w-4" aria-hidden="true" /> Use it</Link> : null}
              </>
            }
          />
          <div className="mb-4 flex flex-wrap gap-2">
            <Badge tone={s.on ? "green" : "slate"}>{s.on ? "On" : "Off"}</Badge>
            <Badge>{s.ready ? (s.changed ? "Ready-made, changed by you" : "Ready-made") : "Your agency's"}</Badge>
            {pages.length ? <span className="text-sm text-slate-500">Offered on {pages.join(", ")}</span> : null}
          </div>
          <Card className="max-w-3xl p-5 sm:p-6">
            <h2 className="text-sm font-medium text-slate-500">What {ASSISTANT} does</h2>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{s.steps}</p>
          </Card>
          {admin && (!s.ready || s.changed) ? (
            <div className="mt-6 text-sm">
              {remove ? (
                <form action={removeSkillAction} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="skill" value={s.key} />
                  <span className="text-slate-700">{s.ready ? "Your changes will be lost." : "Everyone in the agency will lose it."}</span>
                  <button className="rounded-full border border-red-200 px-4 py-2 font-medium text-red-700 hover:bg-red-50">{s.ready ? "Put it back" : "Delete it"}</button>
                  <Link href={page} className="text-slate-600 hover:text-slate-900">Keep it</Link>
                </form>
              ) : <Link href={`${page}?remove=1`} className="text-slate-500 underline underline-offset-4 hover:text-red-700">{s.ready ? "Put it back as it came" : "Delete this skill"}</Link>}
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

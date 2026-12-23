import Link from "next/link";
import { Plus, Sparkles } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Badge, buttonClass, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { locked } from "@/lib/plans/usage";
import { allSkills, type Skill } from "@/lib/skills/store";

export const metadata = { title: "Skills" };
export const dynamic = "force-dynamic";

/** The jobs Swarmp knows how this agency wants done. */
export default async function SkillsPage() {
  const user = await requireUser();
  const admin = user.role === "ADMIN";
  const [skills, no] = await Promise.all([allSkills(user.agencyId), locked(user.agencyId, "skills")]);
  const mine = skills.filter((s) => !s.ready);
  const grid = (list: Skill[]) => (
    <ul className="grid gap-3 sm:grid-cols-2 md:gap-4 xl:grid-cols-3">
      {list.map((s) => (
        <li key={s.key}>
          <Link href={`/skills/${s.key}`} className="flex h-full flex-col rounded-card border border-line bg-white p-5 transition duration-200 hover:border-slate-300 hover:shadow-card-hover">
            <span className="flex items-start justify-between gap-3">
              <span className="font-medium text-slate-900">{s.name}</span>
              {!s.on ? <Badge tone="slate">Off</Badge> : s.changed ? <Badge>Changed by you</Badge> : null}
            </span>
            <span className="mt-1.5 text-sm text-slate-500">{s.about}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
  const teach = `/swarmp?q=${encodeURIComponent("I want to add a skill. Ask me how we do the job, then write it up for me to approve: ")}`;
  return (
    <>
      <PageTitle
        title="Skills."
        subtitle={`Jobs ${ASSISTANT} knows how to do your way.`}
        description={`Each one is written down once, then ${ASSISTANT} follows it whenever the job comes up, on any page and in the apps you've connected. Ask for one by name, or just ask for the job. Nothing changes until you approve it.`}
        actions={admin && !no ? (
          <>
            <Link href={teach} className={subtleButtonClass}><Sparkles className="h-4 w-4 text-ai-500" aria-hidden="true" /> Teach {ASSISTANT} one</Link>
            <Link href="/skills/new" className={buttonClass}><Plus className="h-4 w-4" aria-hidden="true" /> Write a skill</Link>
          </>
        ) : null}
      />
      <section>
        <h2 className="mb-3 text-base font-semibold text-slate-900">Your agency&apos;s</h2>
        {no ? <p className="mb-3 rounded-card bg-slate-100 p-4 text-sm text-slate-700">{no}{mine.length ? ` ${mine.length === 1 ? "Yours is" : "Yours are"} kept, and ${ASSISTANT} uses ${mine.length === 1 ? "it" : "them"} again when you do.` : ""}</p> : null}
        {no && !mine.length ? null : mine.length ? grid(mine) : <p className="rounded-card border border-dashed border-slate-300 p-6 text-sm text-slate-500">{admin ? "None yet. Write down a job you do the same way every time, and everyone in the agency can use it." : "None yet. An admin can add skills for everyone in the agency."}</p>}
      </section>
      <section className="mt-10">
        <h2 className="mb-3 text-base font-semibold text-slate-900">Ready-made</h2>
        {grid(skills.filter((s) => s.ready))}
      </section>
    </>
  );
}

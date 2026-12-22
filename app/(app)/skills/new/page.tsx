import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { requireAdmin } from "@/lib/auth";
import { SKILL_LIMITS } from "@/lib/skills/store";

import { SkillForm } from "../SkillForm";

export const metadata = { title: "Write a skill" };

export default async function NewSkillPage() {
  await requireAdmin();
  return (
    <>
      <Link href="/skills" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Skills</Link>
      <PageTitle title="Write a skill" description="Everyone in the agency will be able to use it." />
      <SkillForm limits={SKILL_LIMITS} />
    </>
  );
}

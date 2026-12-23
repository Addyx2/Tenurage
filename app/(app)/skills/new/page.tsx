import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { redirect } from "next/navigation";

import { PageTitle } from "@/components/PageTitle";
import { SkillForm } from "@/components/swarmp/SkillForm";
import { requireAdmin } from "@/lib/auth";
import { locked } from "@/lib/plans/usage";

export const metadata = { title: "Write a skill" };

export default async function NewSkillPage() {
  const user = await requireAdmin();
  if (await locked(user.agencyId, "skills")) redirect("/skills");
  return (
    <>
      <Link href="/skills" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Skills</Link>
      <PageTitle title="Write a skill" description="Everyone in the agency will be able to use it." />
      <SkillForm />
    </>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Card, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";

import { deleteApplicantAction } from "../../actions";
import { ApplicantForm } from "../../ApplicantForm";

export const metadata = { title: "Edit applicant" };
export const dynamic = "force-dynamic";

export default async function EditApplicantPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const a = await prisma.applicant.findFirst({ where: { id, agencyId: user.agencyId } });
  if (!a) notFound();
  return (
    <>
      <PageTitle title={`Edit ${a.firstName} ${a.lastName}`} actions={<Link href={`/applicants/${a.id}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Back</Link>} />
      {a.reapitId ? <p className="mb-4 max-w-2xl rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">This applicant comes from Reapit. Change them there: the next daily sync replaces everything here except your notes.</p> : null}
      <Card className="max-w-2xl p-6">
        <ApplicantForm id={a.id} initial={{ firstName: a.firstName, lastName: a.lastName, phone: a.phone ? displayPhone(a.phone) : "", email: a.email ?? "", market: a.market, minBedrooms: String(a.minBedrooms), maxPrice: String(a.maxPrice), areas: a.areas.join(", "), notes: a.notes }} />
      </Card>
      <details className="mt-6 max-w-2xl rounded-card border border-line bg-white p-6 text-sm">
        <summary className="cursor-pointer font-medium">Delete this applicant</summary>
        <p className="mt-3 text-slate-600">For someone who asks you to erase their details. It removes them and their texts for good, and frees any viewing they have booked. To stop matching them but keep the record, archive them instead.{a.reapitId ? " Delete them in Reapit first, or the next sync brings them back." : ""}</p>
        <form action={deleteApplicantAction} className="mt-4 flex flex-wrap items-center gap-3">
          <input type="hidden" name="applicantId" value={a.id} />
          <label className="flex items-center gap-2"><input type="checkbox" required /> I understand this can&apos;t be undone</label>
          <button className={`${subtleButtonClass} text-red-700 hover:border-red-300`}>Delete for good</button>
        </form>
      </details>
    </>
  );
}

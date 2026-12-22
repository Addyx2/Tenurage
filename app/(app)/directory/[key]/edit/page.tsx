import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";

import { ContactForm } from "../../ContactForm";

export const metadata = { title: "Edit contact" };
export const dynamic = "force-dynamic";

export default async function EditContactPage({ params }: { params: Promise<{ key: string }> }) {
  const user = await requireUser();
  const key = decodeURIComponent((await params).key);
  const c = key.startsWith("contact-") ? await prisma.contact.findFirst({ where: { id: key.slice(8), agencyId: user.agencyId } }) : null;
  if (!c) notFound();
  return (
    <>
      <PageTitle title={c.name ? `Edit ${c.name}` : "Edit contact"} actions={<Link href={`/directory/${key}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Back</Link>} />
      <Card className="max-w-2xl p-6">
        <ContactForm id={c.id} initial={{ name: c.name, kind: c.kind, phone: c.phone ? displayPhone(c.phone) : "", email: c.email ?? "", source: c.source, notes: c.notes, marketing: c.marketingAt ? "on" : "", marketingHow: c.marketingHow }} />
      </Card>
    </>
  );
}

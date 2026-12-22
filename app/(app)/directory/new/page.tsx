import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";

import { ContactForm } from "../ContactForm";

export const metadata = { title: "Add someone" };

export default async function NewContactPage({ searchParams }: { searchParams: Promise<{ name?: string; phone?: string }> }) {
  await requireUser();
  const { name, phone } = await searchParams;
  return (
    <>
      <PageTitle title="Add someone" description="For people who aren't an applicant, tenant, landlord or partner. Those are in the Directory already, from their own pages." />
      <Card className="max-w-2xl p-6"><ContactForm initial={{ name: String(name ?? "").slice(0, 120), phone: String(phone ?? "").slice(0, 30) }} /></Card>
    </>
  );
}

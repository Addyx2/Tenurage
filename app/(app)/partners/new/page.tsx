import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";

import { PartnerForm } from "../PartnerForm";

export const metadata = { title: "Add a partner" };

export default async function NewPartnerPage() {
  await requireUser();
  return (
    <>
      <PageTitle title="Add a partner" description="Someone outside the agency you work with, such as a gas engineer or a landlord's solicitor." />
      <Card className="max-w-2xl p-6"><PartnerForm /></Card>
    </>
  );
}

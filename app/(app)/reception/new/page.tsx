import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";

import { EnquiryForm } from "./EnquiryForm";

export const metadata = { title: "Add an enquiry" };

export default async function NewEnquiryPage() {
  await requireUser();
  return (
    <>
      <PageTitle title="Add an enquiry" description="For calls, emails, walk-ins and portal enquiries. Reception triages it straight away." />
      <Card className="max-w-2xl p-6"><EnquiryForm /></Card>
    </>
  );
}

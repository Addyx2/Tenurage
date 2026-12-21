import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { TEMPLATES } from "@/lib/import";

import { ImportForm } from "./ImportForm";

export const metadata = { title: "Import" };
export const maxDuration = 60;

export default async function ImportPage() {
  await requireUser();
  return (
    <>
      <PageTitle title="Import" description="Bring in your properties and applicants from a spreadsheet, or an export from the system you use now. Importing a file twice doesn't add anyone twice." />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="p-6"><h2 className="mb-4 text-lg font-semibold">Properties</h2><ImportForm kind="properties" template={TEMPLATES.properties} /></Card>
        <Card className="p-6"><h2 className="mb-4 text-lg font-semibold">Applicants</h2><ImportForm kind="applicants" template={TEMPLATES.applicants} /></Card>
      </div>
    </>
  );
}

import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";

import { matterChoices } from "../choices";
import { MatterForm } from "../MatterForm";

export const metadata = { title: "Add a legal record" };
export const dynamic = "force-dynamic";

export default async function NewMatterPage() {
  const user = await requireUser();
  return (
    <>
      <PageTitle title="Add a legal record" description="A dispute, court case, power of attorney, or anything else with a date to keep." />
      <Card className="max-w-2xl p-6"><MatterForm {...await matterChoices(user.agencyId)} /></Card>
    </>
  );
}

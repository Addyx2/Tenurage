import { PageTitle } from "@/components/PageTitle";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";

import { NameForm, PasswordForm } from "./AccountForms";

export const metadata = { title: "Your account" };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <>
      <PageTitle title="Your account" description={`You sign in to ${user.agency.name} as ${user.email}.`} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="p-5"><h2 className="text-base font-semibold">Your name</h2><NameForm firstName={user.firstName} lastName={user.lastName} /></Card>
        <Card className="p-5"><h2 className="text-base font-semibold">Password</h2><PasswordForm /></Card>
      </div>
    </>
  );
}

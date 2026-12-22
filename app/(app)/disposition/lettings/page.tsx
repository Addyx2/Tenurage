import { requireUser } from "@/lib/auth";

import { RecordsPage } from "../records";

export const metadata = { title: "Lettings" };
export const dynamic = "force-dynamic";

export default async function LettingsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireUser();
  return <RecordsPage agencyId={user.agencyId} market="LET" year={(await searchParams).year} />;
}

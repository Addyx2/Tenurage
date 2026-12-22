import { requireUser } from "@/lib/auth";

import { RecordsPage } from "../records";

export const metadata = { title: "Sales" };
export const dynamic = "force-dynamic";

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireUser();
  return <RecordsPage agencyId={user.agencyId} market="SALE" year={(await searchParams).year} />;
}

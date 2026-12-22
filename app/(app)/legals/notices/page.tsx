import { BellRing } from "lucide-react";

import { PageTitle } from "@/components/PageTitle";
import { street } from "@/components/PropertyCard";
import { EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayLabel, URGENCY } from "@/lib/compliance";
import { prisma } from "@/lib/db";
import { isNoticeKind, NOTICE_KINDS, noticeStatus } from "@/lib/legals/rules";
import { noticeFacts } from "@/lib/legals/store";
import { money } from "@/lib/matching";
import { londonDay } from "@/lib/time";

import { Pills, Rows } from "../parts";

export const metadata = { title: "Notices" };
export const dynamic = "force-dynamic";

/** Every notice on every tenancy: rent increases, notices to leave, and tenants' own. */
export default async function NoticesPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requireUser();
  const show = (await searchParams).show ?? "";
  const kind = isNoticeKind(show) ? show : null;
  const today = londonDay();
  const all = await prisma.legalNotice.findMany({ where: { agencyId: user.agencyId, ...(kind ? { kind } : {}) }, include: { tenancy: { include: { property: { select: { address: true } } } } }, orderBy: { servedOn: "desc" }, take: 500 });
  const rows = all.map((n) => {
    const f = noticeFacts(n);
    const about = isNoticeKind(n.kind) ? NOTICE_KINDS[n.kind].label : "Notice";
    return { id: n.id, open: n.status === "OPEN", href: `/legals/${n.tenancyId}#notices`, title: `${about}${n.newRent ? ` to ${money(n.newRent, "LET")}` : ""}`, detail: `${street(n.tenancy.property.address)} · ${n.tenancy.tenants}`, note: `Given ${dayLabel(f.servedOn)}`, status: noticeStatus(f, today) };
  });
  const open = rows.filter((r) => r.open).sort((a, b) => URGENCY[a.status.state] - URGENCY[b.status.state] || (a.status.date ?? "").localeCompare(b.status.date ?? ""));
  const closed = rows.filter((r) => !r.open);
  return (
    <>
      <PageTitle title="Notices." subtitle={open.length ? `${open.length} running.` : undefined} description="Rent increases, notices to leave and tenants' own notices. Record a new one from its tenancy, in Agreements." />
      <div className="space-y-4">
        <Pills path="/legals/notices" value={kind ?? ""} options={[{ value: "", label: "All" }, { value: "RENT", label: "Rent increases" }, { value: "POSSESSION", label: "Notices to leave" }, { value: "TENANT", label: "From tenants" }]} />
        {open.length ? <Rows title="Running" rows={open} /> : null}
        {closed.length ? <Rows title="Finished or withdrawn" rows={closed} /> : null}
        {rows.length ? null : <EmptyState icon={BellRing} title="No notices" description="Open a tenancy to record one. Tenurage works out the earliest date it can take effect." />}
      </div>
    </>
  );
}

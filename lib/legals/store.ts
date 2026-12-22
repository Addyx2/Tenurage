import type { LegalNotice, Tenancy } from "@prisma/client";

import { URGENCY, type Status } from "@/lib/compliance";
import { day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";
import { signState } from "@/lib/walkthroughs/rules";

import { NOTICE_KINDS, noticeStatus, tenancyItems, type NoticeKind, type TenancyDates } from "./rules";

/** A tenancy's days as the rules read them. */
export const tenancyFacts = (t: Tenancy): TenancyDates => ({
  rent: t.rent,
  rentDay: t.rentDay,
  depositPence: t.depositPence,
  startOn: day(t.startOn)!,
  endOn: day(t.endOn),
  rentChangedOn: day(t.rentChangedOn),
  rightToRentOn: day(t.rightToRentOn),
  rightToRentUntil: day(t.rightToRentUntil),
  termsOn: day(t.termsOn),
  depositOn: day(t.depositOn),
  protectedOn: day(t.protectedOn),
  depositInfoOn: day(t.depositInfoOn),
});
export const noticeFacts = (n: LegalNotice) => ({ kind: n.kind, status: n.status, servedOn: day(n.servedOn)!, effectiveOn: day(n.effectiveOn)! });

export interface Due {
  key: string;
  label: string;
  tenancyId: string;
  tenants: string;
  address: string;
  status: Status;
  /** It's about a notice, not the tenancy's paperwork. */
  notice?: boolean;
}

/** Everything the agency's tenancies need, most urgent first: paperwork, then notices that have come due. */
export async function legalItems(agencyId: string): Promise<Due[]> {
  const today = londonDay();
  const tenancies = await prisma.tenancy.findMany({ where: { agencyId, OR: [{ endOn: null }, { endOn: { gte: toDate(today)! } }, { notices: { some: { status: "OPEN" } } }] }, include: { property: { select: { address: true } }, notices: { where: { status: "OPEN" } }, signOffs: { select: { name: true, signedAt: true } } } });
  const due = tenancies.flatMap((t) => {
    const about = { tenancyId: t.id, tenants: t.tenants, address: t.property.address };
    // Once it has ended, nobody is going to sign what it was like at the start.
    const signed = !t.endOn || t.endOn >= toDate(today)! ? signState(t.signOffs) : null;
    return [
      ...tenancyItems(tenancyFacts(t), today).map((i) => ({ ...about, key: `${t.id}-${i.key}`, label: i.label, status: i.status })),
      ...(signed ? [{ ...about, key: `${t.id}-moveIn`, label: "Move-in record", status: signed }] : []),
      ...t.notices.map((n) => ({ ...about, key: n.id, label: NOTICE_KINDS[n.kind as NoticeKind]?.label ?? "Notice", status: noticeStatus(noticeFacts(n), today), notice: true })),
    ];
  });
  return due.sort((a, b) => URGENCY[a.status.state] - URGENCY[b.status.state] || (a.status.date ?? "9999").localeCompare(b.status.date ?? "9999") || a.address.localeCompare(b.address));
}

/** Confirms what a notice brought about: the new rent, or the end of the tenancy. Only once its day has come. */
export async function finishNotice(agencyId: string, id: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const n = await tx.legalNotice.findFirst({ where: { id, agencyId, status: "OPEN", effectiveOn: { lte: toDate(londonDay())! } } });
    if (!n) return false;
    const { count } = await tx.legalNotice.updateMany({ where: { id, status: "OPEN" }, data: { status: "DONE" } });
    if (!count) return false;
    if (n.kind === "RENT" && n.newRent) await tx.tenancy.update({ where: { id: n.tenancyId }, data: { rent: n.newRent, rentChangedOn: n.effectiveOn } });
    if (n.kind !== "RENT") {
      // A notice to leave runs out before the tenant has gone, so that one ends today, not on its date.
      await endTenancyIn(tx, n.tenancyId, n.kind === "TENANT" ? n.effectiveOn : toDate(londonDay())!);
    }
    return true;
  });
}

type Tx = Pick<typeof prisma, "tenancy" | "legalNotice">;
/** Ends a tenancy, and any notice still open on it. */
export async function endTenancyIn(tx: Tx, tenancyId: string, endOn: Date) {
  await tx.tenancy.update({ where: { id: tenancyId }, data: { endOn } });
  await tx.legalNotice.updateMany({ where: { tenancyId, status: "OPEN" }, data: { status: "DONE" } });
}

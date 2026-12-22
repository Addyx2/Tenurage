import type { Agreement, Landlord, LegalMatter, Ownership } from "@prisma/client";

import { URGENCY, type Status } from "@/lib/compliance";
import { day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { londonDay } from "@/lib/time";

import { AGREEMENT_KINDS, agreementItems, landlordItems, matterStatus, ownershipItems, type AgreementFacts, type OwnerItem, type OwnershipFacts } from "./owners";

/** The properties that need an owner and an agreement: the ones the agency still acts on. */
export const ACTED_ON = { status: { notIn: ["WITHDRAWN", "SOLD"] } };

export const landlordFacts = (l: Landlord) => ({ kind: l.kind, identityOn: day(l.identityOn), abroad: l.abroad, taxApproval: l.taxApproval });
export const ownershipFacts = (o: Ownership, market: string): OwnershipFacts => ({ market, tenure: o.tenure, provedOn: day(o.provedOn), lenderConsent: o.lenderConsent, freeholderConsent: o.freeholderConsent });
export const agreementFacts = (a: Agreement & { landlord: { kind: string } }): AgreementFacts => ({ signedOn: day(a.signedOn), canCancel: a.signedAway && a.landlord.kind === "PERSON", startOn: day(a.startOn)!, fixedUntil: day(a.fixedUntil), endedOn: day(a.endedOn) });
export const matterFacts = (m: LegalMatter) => ({ nextOn: day(m.nextOn), closedOn: day(m.closedOn) });
/** An agreement that hasn't ended, for a query. */
export const liveOn = (today: string) => ({ OR: [{ endedOn: null }, { endedOn: { gte: toDate(today)! } }] });

export type Area = "landlords" | "ownerships" | "agreements" | "other";
export interface OwnerDue {
  key: string;
  area: Area;
  label: string;
  /** The property, or whoever it's about. */
  about: string;
  detail: string;
  href: string;
  status: Status;
}

/** Everything landlords, ownerships, agreements and other legal records need, most urgent first. */
export async function ownerItems(agencyId: string): Promise<OwnerDue[]> {
  const today = londonDay();
  const [properties, landlords, matters] = await Promise.all([
    prisma.property.findMany({ where: { agencyId, ...ACTED_ON }, select: { id: true, address: true, market: true, ownership: { include: { owners: { include: { landlord: { select: { name: true } } } } } }, agreements: { where: liveOn(today), include: { landlord: { select: { name: true, kind: true } } } } } }),
    prisma.landlord.findMany({ where: { agencyId, archivedAt: null }, include: rentFrom(today) }),
    prisma.legalMatter.findMany({ where: { agencyId, closedOn: null }, include: { property: { select: { address: true } }, landlord: { select: { name: true } } } }),
  ]);
  const due: OwnerDue[] = [];
  const add = (about: Omit<OwnerDue, "key" | "label" | "status">, id: string, items: OwnerItem[]) => due.push(...items.map((i) => ({ ...about, key: `${id}-${i.key}`, label: i.label, status: i.status })));
  for (const p of properties) {
    const owner = { area: "ownerships" as const, about: p.address, detail: p.ownership?.owners.map((o) => o.landlord.name).join(" and ") ?? "", href: `/legals/ownerships/${p.id}` };
    add(owner, p.id, p.ownership ? ownershipItems(ownershipFacts(p.ownership, p.market)) : [{ key: "owner", label: "Owner", help: "", status: { state: "missing", label: "No owner recorded", date: null } }]);
    if (!p.agreements.length) add({ area: "agreements", about: p.address, detail: owner.detail, href: `/legals/agreements/new?property=${p.id}` }, p.id, [{ key: "agreement", label: "Agreement", help: "", status: { state: "missing", label: "No agreement recorded", date: null } }]);
    for (const a of p.agreements) add({ area: "agreements", about: p.address, detail: a.landlord.name, href: `/legals/agreements/${a.id}` }, a.id, agreementItems(agreementFacts(a), today));
  }
  for (const l of landlords) add({ area: "landlords", about: l.name, detail: "", href: `/legals/landlords/${l.id}` }, l.id, landlordItems(landlordFacts(l), collectsFor(l)));
  for (const m of matters) due.push({ key: m.id, area: "other", label: m.nextWhat || m.title, about: m.nextWhat ? m.title : (m.property?.address ?? m.landlord?.name ?? ""), detail: m.nextWhat ? (m.property?.address ?? m.landlord?.name ?? "") : "", href: `/legals/other/${m.id}`, status: matterStatus(matterFacts(m), today) });
  return due.sort((a, b) => URGENCY[a.status.state] - URGENCY[b.status.state] || (a.status.date ?? "9999").localeCompare(b.status.date ?? "9999") || a.about.localeCompare(b.about));
}

/** What `collectsFor` needs of a landlord: live agreements on everything they own, whichever owner signed. */
export const rentFrom = (today: string) => ({ agreements: { where: liveOn(today), select: { kind: true } }, shares: { select: { ownership: { select: { property: { select: { agreements: { where: liveOn(today), select: { kind: true } } } } } } } } });
/** Whether the agency collects rent for a landlord, as the one who signed or as another owner. */
export const collectsFor = (l: { agreements: { kind: string }[]; shares: { ownership: { property: { agreements: { kind: string }[] } } }[] }) => [...l.agreements, ...l.shares.flatMap((s) => s.ownership.property.agreements)].some((a) => AGREEMENT_KINDS[a.kind]?.collects);

type OwnershipInput = Omit<Ownership, "id" | "agencyId" | "propertyId" | "createdAt" | "updatedAt">;

/** Saves who owns a property, all owners at once, so the shares always add up. */
export async function saveOwnership(agencyId: string, propertyId: string, data: OwnershipInput, owners: { landlordId: string; shareBp: number }[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const ids = owners.map((o) => o.landlordId);
  const [property, known] = await Promise.all([prisma.property.findFirst({ where: { id: propertyId, agencyId }, select: { id: true } }), prisma.landlord.count({ where: { agencyId, id: { in: ids } } })]);
  if (!property) return { ok: false, error: "That property isn't there any more." };
  if (known !== ids.length) return { ok: false, error: "Choose the owners again." };
  await prisma.$transaction(async (tx) => {
    // One save at a time for a property, or two at once could leave both sets of owners.
    await lockProperty(tx, agencyId, propertyId);
    const o = await tx.ownership.upsert({ where: { propertyId }, create: { ...data, agencyId, propertyId }, update: data });
    await tx.ownershipShare.deleteMany({ where: { ownershipId: o.id } });
    await tx.ownershipShare.createMany({ data: owners.map((x) => ({ ...x, ownershipId: o.id })) });
  });
  return { ok: true };
}

type AgreementInput = Omit<Agreement, "id" | "agencyId" | "propertyId" | "landlordId" | "endedOn" | "createdById" | "createdAt" | "updatedAt">;

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type Saved = { ok: true; id: string } | { ok: false; error: string };

/** Whether another agreement on the property covers any of these days. Lock the property first. */
async function overlaps(tx: Tx, propertyId: string, not: string | undefined, startOn: Date, endedOn: Date | null) {
  return (await tx.agreement.count({ where: { propertyId, ...(not ? { id: { not } } : {}), OR: [{ endedOn: null }, { endedOn: { gte: startOn } }], ...(endedOn ? { startOn: { lte: endedOn } } : {}) } })) > 0;
}
const lockProperty = async (tx: Tx, agencyId: string, id: string) => (await tx.$queryRaw<unknown[]>`SELECT 1 FROM "Property" WHERE "id" = ${id} AND "agencyId" = ${agencyId} FOR UPDATE`).length > 0;
const OVERLAP = "Another agreement on this property covers that time. End that one first.";

/** Adds an agreement, or changes one. A property has one at a time, so its fee and who collects the rent are never in doubt. */
export async function saveAgreement(agencyId: string, about: { id?: string; propertyId: string; landlordId: string; createdById?: string }, data: AgreementInput): Promise<Saved> {
  const { id, propertyId, landlordId, createdById } = about;
  if (!(await prisma.landlord.count({ where: { id: landlordId, agencyId } }))) return { ok: false, error: "Choose who it's with." };
  return prisma.$transaction(async (tx): Promise<Saved> => {
    if (!(await lockProperty(tx, agencyId, propertyId))) return { ok: false, error: "Choose the property." };
    const mine = id ? await tx.agreement.findFirst({ where: { id, agencyId, propertyId } }) : null;
    if (id && !mine) return { ok: false, error: "That agreement isn't there any more." };
    if (mine?.endedOn && mine.endedOn < data.startOn) return { ok: false, error: "It can't start after the day it ended." };
    if (await overlaps(tx, propertyId, id, data.startOn, mine?.endedOn ?? null)) return { ok: false, error: OVERLAP };
    const saved = id ? await tx.agreement.update({ where: { id }, data: { ...data, landlordId } }) : await tx.agreement.create({ data: { ...data, agencyId, propertyId, landlordId, createdById } });
    return { ok: true, id: saved.id };
  });
}

/** Sets an agreement's last day, or with none, lets it carry on. */
export async function endAgreement(agencyId: string, id: string, endedOn: Date | null): Promise<Saved> {
  const found = await prisma.agreement.findFirst({ where: { id, agencyId }, select: { propertyId: true } });
  if (!found) return { ok: false, error: "That agreement isn't there any more." };
  return prisma.$transaction(async (tx): Promise<Saved> => {
    await lockProperty(tx, agencyId, found.propertyId);
    const a = await tx.agreement.findUniqueOrThrow({ where: { id } });
    if (endedOn && endedOn < a.startOn) return { ok: false, error: "Enter the last day, on or after it started." };
    if (await overlaps(tx, a.propertyId, id, a.startOn, endedOn)) return { ok: false, error: OVERLAP };
    await tx.agreement.update({ where: { id }, data: { endedOn } });
    return { ok: true, id };
  });
}

/** Archives a landlord, unless the agency still acts for them. */
export async function archiveLandlord(agencyId: string, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const today = londonDay();
  const l = await prisma.landlord.findFirst({ where: { id, agencyId }, include: { shares: { where: { ownership: { property: ACTED_ON } }, include: { ownership: { include: { property: { select: { address: true } } } } } }, agreements: { where: liveOn(today), include: { property: { select: { address: true } } } } } });
  if (!l) return { ok: false, error: "They aren't there any more." };
  const still = l.shares[0]?.ownership.property.address;
  if (still) return { ok: false, error: `They still own ${still}. Change its owner or withdraw the property first.` };
  if (l.agreements[0]) return { ok: false, error: `Their agreement for ${l.agreements[0].property.address} hasn't ended.` };
  await prisma.landlord.update({ where: { id }, data: { archivedAt: new Date() } });
  return { ok: true };
}

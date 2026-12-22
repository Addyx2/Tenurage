import type { Prisma } from "@prisma/client";

import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { idFromHref } from "@/lib/files/types";
import { AGREEMENT_KINDS, agreementLabel } from "@/lib/legals/owners";
import { londonDay } from "@/lib/time";
import { kindLabel } from "@/lib/walkthroughs/rules";

import { dealDates, ownerOf, tenancyDates, tenancyFrom, termsFor, type RecordDate } from "./records";

// Sales and lettings made, from finished offers and from tenancies added
// straight to Legals, with everything else in Tenurage that belongs to each.

export interface MadeRecord {
  id: string;
  /** Its own page: the offer, or the tenancy when there wasn't one. */
  href: string;
  dealId: string | null;
  market: string;
  property: { id: string; address: string; status: string };
  who: string;
  amount: number;
  /** When it got going, and the day it was sold or let. */
  from: string;
  madeOn: string;
  dates: RecordDate[];
  tenancyId: string | null;
  tenancyLink: string | null;
}

export interface LinkedItem {
  key: string;
  label: string;
  href: string;
  day: string | null;
}

export interface Linked {
  docs: LinkedItem[];
  walkthroughs: LinkedItem[];
  tenancy: LinkedItem | null;
  /** The agency's terms with the seller or landlord. */
  terms: LinkedItem | null;
  owners: LinkedItem[];
}

const property = { select: { id: true, address: true, status: true } } as const;
const dealInclude = { property, tenancy: { select: { id: true, startOn: true, endOn: true, link: true } } } satisfies Prisma.DealInclude;
type DealRow = Prisma.DealGetPayload<{ include: typeof dealInclude }>;

function fromDeal(d: DealRow, today: string): MadeRecord {
  const facts = { market: d.market, offeredOn: day(d.offeredOn)!, acceptedOn: day(d.acceptedOn), closedOn: day(d.closedOn), steps: d.steps, tenancy: d.tenancy && { startOn: day(d.tenancy.startOn)!, endOn: day(d.tenancy.endOn) } };
  const madeOn = (d.market === "LET" ? facts.tenancy?.startOn : null) ?? facts.closedOn ?? today;
  return { id: d.id, href: `/disposition/${d.id}`, dealId: d.id, market: d.market, property: d.property, who: d.name, amount: d.amount, from: facts.offeredOn, madeOn, dates: dealDates(facts, today), tenancyId: d.tenancy?.id ?? null, tenancyLink: d.tenancy?.link ?? null };
}

/** Every sale or let made, newest first. */
export async function madeRecords(agencyId: string, market: "SALE" | "LET", propertyIds?: string[]): Promise<MadeRecord[]> {
  const today = londonDay();
  const where = { agencyId, ...(propertyIds ? { propertyId: { in: propertyIds } } : {}) };
  const [deals, tenancies] = await Promise.all([
    prisma.deal.findMany({ where: { ...where, market, stage: "COMPLETED" }, include: dealInclude }),
    market === "LET" ? prisma.tenancy.findMany({ where: { ...where, dealId: null }, include: { property } }) : [],
  ]);
  return [
    ...deals.map((d) => fromDeal(d, today)),
    ...tenancies.map((t): MadeRecord => {
      const facts = { startOn: day(t.startOn)!, endOn: day(t.endOn), depositOn: day(t.depositOn), rightToRentOn: day(t.rightToRentOn) };
      return { id: t.id, href: `/legals/${t.id}`, dealId: null, market: "LET", property: t.property, who: t.tenants, amount: t.rent, from: tenancyFrom(facts), madeOn: facts.startOn, dates: tenancyDates(facts, today), tenancyId: t.id, tenancyLink: t.link };
    }),
  ].sort((a, b) => b.madeOn.localeCompare(a.madeOn) || a.property.address.localeCompare(b.property.address));
}

/** An offer as a record, once it's agreed or made. */
export async function dealRecord(agencyId: string, dealId: string): Promise<MadeRecord | null> {
  const d = await prisma.deal.findFirst({ where: { id: dealId, agencyId, stage: { in: ["ACCEPTED", "COMPLETED"] } }, include: dealInclude });
  return d && fromDeal(d, londonDay());
}

/** Properties marked sold or let by hand, with no record of it. */
export const unrecorded = (agencyId: string, market: "SALE" | "LET") =>
  prisma.property.findMany({ where: { agencyId, market, status: market === "SALE" ? "SOLD" : "LET", deals: { none: { market, stage: "COMPLETED" } }, ...(market === "LET" ? { tenancies: { none: {} } } : {}) }, select: { id: true, address: true, postcode: true }, orderBy: { address: "asc" } });

/** The docs, walkthroughs and agreements that go with each record, by its id. */
export async function linkedTo(agencyId: string, records: MadeRecord[]): Promise<Map<string, Linked>> {
  const propertyIds = [...new Set(records.map((r) => r.property.id))];
  const where = { agencyId, propertyId: { in: propertyIds } };
  if (!propertyIds.length) return new Map();
  const [sales, lets, documents, files, walkthroughs, agreements, ownerships] = await Promise.all([
    madeRecords(agencyId, "SALE", propertyIds),
    madeRecords(agencyId, "LET", propertyIds),
    prisma.document.findMany({ where, select: { id: true, title: true, propertyId: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    prisma.file.findMany({ where: { ...where, status: "READY", kind: { in: ["pdf", "document"] } }, select: { id: true, name: true, propertyId: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    prisma.walkthrough.findMany({ where, select: { id: true, kind: true, status: true, propertyId: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    prisma.agreement.findMany({ where, include: { landlord: { select: { id: true, name: true } } } }),
    prisma.ownership.findMany({ where, include: { owners: { include: { landlord: { select: { id: true, name: true } } }, orderBy: { shareBp: "desc" } } } }),
  ]);
  // Everything made on these properties, and the ones asked about, which may still be under way.
  const all = [...new Map([...sales, ...lets, ...records].map((r) => [r.id, r])).values()];
  const out = new Map<string, Linked>();
  for (const r of records) {
    const siblings = all.filter((x) => x.property.id === r.property.id);
    const mine = (x: { propertyId: string | null; createdAt: Date }) => x.propertyId === r.property.id && ownerOf(siblings, londonDay(x.createdAt))?.id === r.id;
    const terms = termsFor(agreements.filter((a) => a.propertyId === r.property.id).map((a) => ({ ...a, sale: AGREEMENT_KINDS[a.kind]?.market === "SALE", startOn: day(a.startOn)!, endedOn: day(a.endedOn) })), r);
    const kept: LinkedItem[] = [];
    // The signed copies kept with the tenancy and the terms, wherever they are.
    for (const [label, link] of [["Tenancy agreement", r.tenancyLink], [r.market === "SALE" ? "Seller's agreement" : "Landlord's agreement", terms?.link]] as const) if (link) kept.push({ key: link, label, href: link, day: null });
    const linkedFiles = new Set(kept.map((k) => idFromHref(k.href)));
    out.set(r.id, {
      docs: [
        ...kept,
        ...files.filter((f) => mine(f) && !linkedFiles.has(f.id)).map((f) => ({ key: f.id, label: f.name, href: `/docs/files/${f.id}`, day: londonDay(f.createdAt) })),
        ...documents.filter(mine).map((d) => ({ key: d.id, label: d.title, href: `/docs/${d.id}`, day: londonDay(d.createdAt) })),
      ],
      walkthroughs: walkthroughs.filter(mine).map((w) => ({ key: w.id, label: `${kindLabel(w.kind)}${w.status === "LOCKED" ? "" : ", not locked"}`, href: `/walkthroughs/${w.id}`, day: londonDay(w.createdAt) })),
      tenancy: r.tenancyId ? { key: r.tenancyId, label: "Tenancy", href: `/legals/${r.tenancyId}`, day: r.madeOn } : null,
      terms: terms && { key: terms.id, label: `${agreementLabel(terms.kind)}${terms.signedOn ? "" : ", not signed"}`, href: `/legals/agreements/${terms.id}`, day: day(terms.signedOn) },
      // Whoever signed the terms at the time. Failing that, whoever owns it now.
      owners: (terms ? [terms.landlord] : (ownerships.find((o) => o.propertyId === r.property.id)?.owners ?? []).map((o) => o.landlord)).map((l) => ({ key: l.id, label: l.name, href: `/legals/landlords/${l.id}`, day: null })),
    });
  }
  return out;
}

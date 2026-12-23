import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";

import { rentRows, termsOn } from "./store";

// What came in for each landlord in a month. It's a working figure for the
// office, not a statement: only the agency's percentage fee is taken off.

export interface LandlordProperty {
  id: string;
  address: string;
  shareBp: number;
  duePence: number;
  inPence: number;
  /** The agency's percentage, in hundredths of a percent. Null when it isn't recorded. */
  feeBp: number | null;
  feePence: number;
  theirsPence: number;
}
export interface LandlordRent {
  id: string;
  name: string;
  properties: LandlordProperty[];
  theirsPence: number;
  withholdTax: boolean;
}

/** Splits an amount by shares that add up to 10000, to the penny. The largest share takes any odd pence. */
export function split(pence: number, shares: number[]): number[] {
  const parts = shares.map((bp) => Math.floor((pence * bp) / 10_000));
  const left = shares.reduce((a, b) => a + b, 0) === 10_000 ? pence - parts.reduce((a, b) => a + b, 0) : 0;
  if (left) parts[shares.indexOf(Math.max(...shares))]! += left;
  return parts;
}

export async function landlordRent(agencyId: string, month: string): Promise<{ landlords: LandlordRent[]; unowned: { id: string; address: string }[] }> {
  const rows = await rentRows(agencyId);
  const byProperty = new Map<string, { row: (typeof rows)[number]; due: number; in: number }>();
  for (const row of rows) {
    const p = byProperty.get(row.tenancy.propertyId) ?? { row, due: 0, in: 0 };
    p.due += row.ledger.lines.filter((l) => l.dueOn.startsWith(month)).reduce((n, l) => n + l.amountPence, 0);
    p.in += row.tenancy.payments.filter((x) => day(x.receivedOn)!.startsWith(month)).reduce((n, x) => n + x.amountPence, 0);
    byProperty.set(row.tenancy.propertyId, p);
  }
  const people = new Map((await prisma.landlord.findMany({ where: { agencyId }, select: { id: true, name: true, abroad: true, taxApproval: true } })).map((l) => [l.id, l]));
  const landlords = new Map<string, LandlordRent>();
  const unowned: { id: string; address: string }[] = [];
  for (const { row, ...sum } of byProperty.values()) {
    const { property } = row.tenancy;
    const owners = property.ownership?.owners ?? [];
    if (!owners.length) unowned.push({ id: property.id, address: property.address });
    if (!owners.length || (!sum.due && !sum.in)) continue;
    const feeBp = termsOn(row.tenancy, `${month}-28`).find((a) => a.kind === "MANAGED" || a.kind === "RENT_COLLECTION")?.feeBp ?? null;
    const feePence = Math.round((sum.in * (feeBp ?? 0)) / 10_000);
    const theirs = split(sum.in - feePence, owners.map((o) => o.shareBp));
    owners.forEach((o, i) => {
      const who = people.get(o.landlord.id)!;
      const l = landlords.get(who.id) ?? { id: who.id, name: who.name, properties: [], theirsPence: 0, withholdTax: who.abroad && !who.taxApproval };
      l.properties.push({ id: property.id, address: property.address, shareBp: o.shareBp, duePence: sum.due, inPence: sum.in, feeBp, feePence, theirsPence: theirs[i]! });
      l.theirsPence += theirs[i]!;
      landlords.set(who.id, l);
    });
  }
  return { landlords: [...landlords.values()].sort((a, b) => a.name.localeCompare(b.name)), unowned };
}

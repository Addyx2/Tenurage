import type { Prisma } from "@prisma/client";

import type { Status } from "@/lib/compliance";
import { day, toDate } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { addDays, londonDay } from "@/lib/time";

import { certain, payerKey, suggest, type Known, type Payable, type Suggestion } from "./match";
import { ledger, rentDays, rentStatus, type Ledger } from "./rules";
import type { MoneyIn } from "./statement";

// Payments: the rent each tenancy owes, the money that came in, and which is
// whose. Tenurage reads payments; it never holds or moves money.

/** The agency's terms on a property that mean the rent comes to it. */
const COLLECTS = ["RENT_COLLECTION", "MANAGED"];

const include = {
  property: {
    select: {
      id: true, address: true, postcode: true,
      agreements: { select: { kind: true, startOn: true, endedOn: true, feeBp: true } },
      ownership: { select: { owners: { select: { shareBp: true, landlord: { select: { id: true, name: true, contact: true, kind: true, phone: true, archivedAt: true } } } } } },
    },
  },
  charges: { orderBy: { dueOn: "asc" } },
  payments: { where: { status: "MATCHED" }, orderBy: { receivedOn: "desc" } },
  messages: { orderBy: { createdAt: "desc" } },
  pause: true,
  notices: { where: { kind: "RENT", status: "OPEN" }, select: { newRent: true, effectiveOn: true } },
} satisfies Prisma.TenancyInclude;
export type RentTenancy = Prisma.TenancyGetPayload<{ include: typeof include }>;

/** The terms in force on a property on a day. */
export const termsOn = (t: Pick<RentTenancy, "property">, on: string) => t.property.agreements.filter((a) => day(a.startOn)! <= on && (!a.endedOn || day(a.endedOn)! >= on));
/** The rent comes to the agency, or nobody has said that it doesn't. */
export function collects(t: Pick<RentTenancy, "property">, on: string): boolean {
  const kinds = termsOn(t, on).map((a) => a.kind);
  return kinds.some((k) => COLLECTS.includes(k)) || !kinds.includes("LET_ONLY");
}

export const settingsOf = (agencyId: string) => prisma.paymentSettings.findUnique({ where: { agencyId } });

/** The rent on a day it's due: a rent increase counts from its first day, even before the office confirms it. */
function rentOn(t: Pick<RentTenancy, "rent" | "notices">, on: string): number {
  const up = t.notices.filter((n) => n.newRent && day(n.effectiveOn)! <= on).sort((a, b) => b.effectiveOn.getTime() - a.effectiveOn.getTime())[0];
  return (up?.newRent ?? t.rent) * 100;
}

/** Raises each month's rent as it falls due. A month already there is left alone, so what the office changed stays. */
export async function raiseRent(agencyId: string, today = londonDay()): Promise<void> {
  const settings = await settingsOf(agencyId);
  if (!settings) return;
  const from = day(settings.trackFrom)!;
  const tenancies = await prisma.tenancy.findMany({ where: { agencyId, startOn: { lte: toDate(today)! }, OR: [{ endOn: null }, { endOn: { gte: settings.trackFrom } }] }, include });
  const due: Prisma.RentChargeCreateManyInput[] = [];
  for (const t of tenancies) {
    const start = day(t.startOn)!;
    const end = day(t.endOn);
    const have = new Set(t.charges.map((c) => c.key));
    for (const d of rentDays(start > from ? start : from, end && end < today ? end : today, t.rentDay)) {
      if (!have.has(d.key) && collects(t, d.dueOn)) due.push({ agencyId, tenancyId: t.id, key: d.key, dueOn: toDate(d.dueOn)!, amountPence: rentOn(t, d.dueOn) });
    }
    // It ended before rent already asked for was due.
    if (end) await prisma.rentCharge.deleteMany({ where: { tenancyId: t.id, kind: "RENT", dueOn: { gt: t.endOn! } } });
  }
  if (due.length) await prisma.rentCharge.createMany({ data: due, skipDuplicates: true });
}

export interface RentRow {
  tenancy: RentTenancy;
  ledger: Ledger;
  status: Status;
  paidPence: number;
  /** No messages: someone paused them. */
  paused: boolean;
}

/** Every payment up to the end of this day has been read, in every account used for rent. Null when one never has. */
export async function bankCheckedTo(agencyId: string): Promise<string | null> {
  const accounts = await prisma.bankAccount.findMany({ where: { agencyId, followed: true }, select: { checkedTo: true } });
  if (!accounts.length || accounts.some((a) => !a.checkedTo)) return null;
  return accounts.map((a) => day(a.checkedTo)!).sort()[0]!;
}

function rowOf(t: RentTenancy, checkedTo: string | null, today: string): RentRow {
  const paidPence = t.payments.reduce((n, p) => n + p.amountPence, 0);
  const l = ledger(t.charges.map((c) => ({ id: c.id, key: c.key, label: c.label, dueOn: day(c.dueOn)!, amountPence: c.amountPence })), paidPence, today);
  return { tenancy: t, ledger: l, status: rentStatus(l, checkedTo, today), paidPence, paused: !!t.pause && (!t.pause.until || day(t.pause.until)! >= today) };
}

/** Tenancies whose rent the agency collects: current ones, and ended ones that still owe or are owed. */
export async function rentRows(agencyId: string, today = londonDay()): Promise<RentRow[]> {
  const [tenancies, checkedTo] = await Promise.all([
    prisma.tenancy.findMany({ where: { agencyId, startOn: { lte: toDate(today)! } }, include, orderBy: { property: { address: "asc" } } }),
    bankCheckedTo(agencyId),
  ]);
  return tenancies
    .map((t) => rowOf(t, checkedTo, today))
    .filter((r) => {
      const end = day(r.tenancy.endOn);
      return !end || end >= today ? r.ledger.lines.length > 0 || collects(r.tenancy, today) : r.ledger.owedPence > 0 || r.ledger.creditPence > 0;
    });
}

export async function rentRow(agencyId: string, tenancyId: string, today = londonDay()): Promise<RentRow | null> {
  const [t, checkedTo] = await Promise.all([prisma.tenancy.findFirst({ where: { id: tenancyId, agencyId }, include }), bankCheckedTo(agencyId)]);
  return t ? rowOf(t, checkedTo, today) : null;
}

/** Money in that nobody has placed yet. One whose tenancy was erased comes back here. */
const UNPLACED = { OR: [{ status: "NEW" }, { status: "MATCHED", tenancyId: null }] } satisfies Prisma.BankPaymentWhereInput;
export const countUnplaced = (agencyId: string) => prisma.bankPayment.count({ where: { agencyId, ...UNPLACED } });

export interface Unplaced {
  id: string;
  receivedOn: string;
  amountPence: number;
  payer: string;
  reference: string;
  suggestions: Suggestion[];
}

const payable = (r: RentRow): Payable => ({ id: r.tenancy.id, tenants: r.tenancy.tenants, address: r.tenancy.property.address, postcode: r.tenancy.property.postcode, rentPence: r.tenancy.rent * 100, owedPence: r.ledger.owedPence });

async function knownPayers(agencyId: string): Promise<Known> {
  const placed = await prisma.bankPayment.findMany({ where: { agencyId, status: "MATCHED", tenancyId: { not: null }, accountId: { not: null } }, select: { payer: true, reference: true, amountPence: true, tenancyId: true }, orderBy: { receivedOn: "desc" }, take: 5000 });
  const known: Known = new Map();
  for (const p of placed) {
    const key = payerKey(p);
    if (!key) continue;
    const to = known.get(key) ?? new Map<string, Set<number>>();
    known.set(key, to.set(p.tenancyId!, (to.get(p.tenancyId!) ?? new Set()).add(p.amountPence)));
  }
  return known;
}

/** What's waiting to be matched, newest first, with whose it might be. */
export async function unplaced(agencyId: string, rows?: RentRow[]): Promise<Unplaced[]> {
  const waiting = await prisma.bankPayment.findMany({ where: { agencyId, ...UNPLACED }, orderBy: [{ receivedOn: "desc" }, { id: "asc" }], take: 500 });
  if (!waiting.length) return [];
  const [tenancies, known] = [(rows ?? (await rentRows(agencyId))).map(payable), await knownPayers(agencyId)];
  return waiting.map((p) => ({ id: p.id, receivedOn: day(p.receivedOn)!, amountPence: p.amountPence, payer: p.payer, reference: p.reference, suggestions: suggest(p, tenancies, known) }));
}

/** Matches what's certain, oldest first, since each one changes what's owed. The rest, and any a person took back, wait for someone. */
export async function matchCertain(agencyId: string): Promise<number> {
  let matched = 0;
  const waiting = await prisma.bankPayment.findMany({ where: { agencyId, status: "NEW", matchedBy: "" }, orderBy: [{ receivedOn: "asc" }, { id: "asc" }], take: 2000 });
  if (!waiting.length) return 0;
  const tenancies = (await rentRows(agencyId)).map(payable);
  const known = await knownPayers(agencyId);
  for (const p of waiting) {
    const best = certain(suggest(p, tenancies, known));
    if (!best) continue;
    const { count } = await prisma.bankPayment.updateMany({ where: { id: p.id, status: "NEW", matchedBy: "" }, data: { status: "MATCHED", tenancyId: best.tenancyId, matchedBy: "Swarmp" } });
    if (!count) continue;
    matched++;
    const t = tenancies.find((x) => x.id === best.tenancyId)!;
    t.owedPence = Math.max(0, t.owedPence - p.amountPence);
    const key = payerKey(p);
    if (key) {
      const to = known.get(key) ?? new Map<string, Set<number>>();
      known.set(key, to.set(t.id, (to.get(t.id) ?? new Set()).add(p.amountPence)));
    }
  }
  return matched;
}

/**
 * Keeps money that came into an account. The same line read again is kept
 * once; two equal payments on one day are told apart by their order.
 */
export async function keepPayments(agencyId: string, accountId: string, payments: MoneyIn[]): Promise<number> {
  const seen = new Map<string, number>();
  const data = payments.map((p) => {
    const same = [p.on, p.amountPence, p.payer, p.reference].join("|").toLowerCase().replace(/\s+/g, " ");
    const n = (seen.get(same) ?? 0) + 1;
    seen.set(same, n);
    return { agencyId, accountId, key: `${accountId}|${same}|${n}`, receivedOn: toDate(p.on)!, amountPence: p.amountPence, payer: p.payer, reference: p.reference };
  });
  let kept = 0;
  for (let i = 0; i < data.length; i += 1000) kept += (await prisma.bankPayment.createMany({ data: data.slice(i, i + 1000), skipDuplicates: true })).count;
  return kept;
}

/** The first day worth reading. Rent paid a few days early still counts; earlier than that, it's more likely last month's. */
export const readFrom = (trackFrom: Date) => addDays(day(trackFrom)!, -4);

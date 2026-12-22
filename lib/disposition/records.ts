// Sales and lettings made: what each record shows, and which of a property's
// paperwork belongs to it. No database here.

import { stepsDone } from "./rules";

export interface RecordDate {
  label: string;
  day: string;
}

export interface DealDates {
  market: string;
  offeredOn: string;
  acceptedOn: string | null;
  closedOn: string | null;
  steps: unknown;
  /** The tenancy a let started, if it's in Legals. */
  tenancy?: { startOn: string; endOn: string | null } | null;
}

export interface TenancyDates {
  startOn: string;
  endOn: string | null;
  depositOn: string | null;
  rightToRentOn: string | null;
}

const dates = (all: [string, string | null | undefined][]): RecordDate[] => all.flatMap(([label, day]) => (day ? [{ label, day }] : [])).sort((a, b) => a.day.localeCompare(b.day));
const moved = (startOn: string, today: string) => (startOn > today ? "Moves in" : "Moved in");
const ended = (endOn: string, today: string) => (endOn < today ? "Moved out" : "Leaves");

/** The days that matter on a sale or a let, in the order they happen. */
export function dealDates(d: DealDates, today: string): RecordDate[] {
  const done = stepsDone(d.steps);
  if (d.market === "SALE") return dates([["Offer in", d.offeredOn], ["Agreed", d.acceptedOn], ["Exchanged", done.exchanged], ["Completed", d.closedOn]]);
  const start = d.tenancy?.startOn ?? d.closedOn;
  return dates([["Offer in", d.offeredOn], ["Agreed", d.acceptedOn], ["Signed", done.signed], [start ? moved(start, today) : "", start], [d.tenancy?.endOn ? ended(d.tenancy.endOn, today) : "", d.tenancy?.endOn]]);
}

/** A let that was added straight to Legals, without an offer. */
export const tenancyDates = (t: TenancyDates, today: string): RecordDate[] => dates([["Right to rent checked", t.rightToRentOn], ["Deposit in", t.depositOn], [moved(t.startOn, today), t.startOn], [t.endOn ? ended(t.endOn, today) : "", t.endOn]]);

/** When a let without an offer got going: the first thing recorded on it. */
export const tenancyFrom = (t: TenancyDates): string => [t.startOn, t.depositOn, t.rightToRentOn].filter((d): d is string => !!d).sort()[0]!;

/**
 * Whose something on a property is, going by its day. A home can be let many
 * times, so each thing goes with the last record that had started by then, or
 * with the first one when it came before them all.
 */
export function ownerOf<T extends { from: string }>(records: T[], day: string): T | null {
  const inOrder = [...records].sort((a, b) => a.from.localeCompare(b.from));
  return inOrder.findLast((r) => r.from <= day) ?? inOrder[0] ?? null;
}

/** The seller's or landlord's terms in force for a record: started by the day it was made, and not over before it began. */
export function termsFor<A extends { sale: boolean; startOn: string; endedOn: string | null }>(terms: A[], r: { market: string; from: string; madeOn: string }): A | null {
  return terms.filter((a) => a.sale === (r.market === "SALE") && a.startOn <= r.madeOn && (!a.endedOn || a.endedOn >= r.from)).sort((a, b) => b.startOn.localeCompare(a.startOn))[0] ?? null;
}

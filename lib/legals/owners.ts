import { dayLabel, SOON_DAYS, type Status } from "@/lib/compliance";
import { addDays } from "@/lib/time";

// Landlords, who owns each property, the agency's agreements with them, and
// other legal records: what each one still needs. No database here, so forms
// in the browser can use it. Days are "2026-12-22" strings, UK time.
//
// The rules come from official guidance, read on 22 December 2026:
// - Landlords who live abroad: an agent who collects their rent takes basic
//   rate tax off it, however small, unless HMRC says in writing not to.
//   https://www.gov.uk/guidance/paying-tax-on-rent-to-landlords-abroad
// - Sanctions: letting agents must report anyone they know or suspect is on
//   the list, from when a landlord instructs them, whatever the rent.
//   https://www.gov.uk/government/publications/financial-sanctions-guidance-for-letting-agents/financial-sanctions-guidance-for-letting-agents
// - A consumer who signs away from the office, or online, can cancel for 14
//   days, and the work can't start in that time unless they ask for it.
//   https://www.legislation.gov.uk/uksi/2013/3134/part/3
// - Fees quoted to consumers include VAT.
//   https://www.bristol.gov.uk/ntselat/estate-agency/fees-charges-and-terms-of-business

export interface OwnerItem {
  key: string;
  label: string;
  help: string;
  status: Status;
}

const ok = (label: string, date: string | null = null): Status => ({ state: "ok", label, date });
const soon = (label: string, date: string | null = null): Status => ({ state: "soon", label, date });
const missing = (label = "No record"): Status => ({ state: "missing", label, date: null });
const none = (label: string): Status => ({ state: "none", label, date: null });
export const has = <T extends object>(o: T, k: string | null | undefined): k is Extract<keyof T, string> => !!k && Object.hasOwn(o, k);

export const LANDLORD_KINDS = { PERSON: "Person", COMPANY: "Company" } as const;
export const TENURES = { FREEHOLD: "Freehold", LEASEHOLD: "Leasehold", SHARE: "Share of freehold", COMMONHOLD: "Commonhold" } as const;
export const HELD = { SOLE: "One owner", JOINT: "Joint tenants", COMMON: "Tenants in common" } as const;
export const CONSENTS = { NONE: "Not needed", ASKED: "Asked, no answer yet", GIVEN: "Given" } as const;
export const MATTER_KINDS = {
  dispute: "Dispute",
  court: "Court case",
  attorney: "Power of attorney",
  insurance: "Insurance",
  licence: "Licence or consent",
  contract: "Other contract",
  other: "Other",
} as const;

export interface AgreementKind {
  label: string;
  market: "LET" | "SALE";
  /** The agency collects the rent, so Payments and overseas tax apply. */
  collects?: boolean;
}
export const AGREEMENT_KINDS: Record<string, AgreementKind> = {
  LET_ONLY: { label: "Let only", market: "LET" },
  RENT_COLLECTION: { label: "Rent collection", market: "LET", collects: true },
  MANAGED: { label: "Full management", market: "LET", collects: true },
  SOLE_AGENCY: { label: "Sole agency", market: "SALE" },
  MULTI_AGENCY: { label: "Multi agency", market: "SALE" },
};
export const agreementLabel = (kind: string) => AGREEMENT_KINDS[kind]?.label ?? "Agreement";
/** The legal title to a property in England has four owners at most. */
export const MOST_OWNERS = 4;
export const isLeasehold = (tenure: string | null) => tenure === "LEASEHOLD" || tenure === "SHARE";

/** "25%", "33.33%". */
export const percent = (bp: number) => `${Number((bp / 100).toFixed(2))}%`;
export function toBp(text: string): number | null {
  const t = text.replace(/[%\s]/g, "");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const bp = Math.round(Number(t) * 100);
  return bp <= 10_000 ? bp : null;
}

/** Splits a property evenly. The odd hundredths go to the first, so it still adds up. */
export function evenShares(n: number): number[] {
  const each = Math.floor(10_000 / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? 10_000 - each * (n - 1) : each));
}

/** Whole years left on a lease. */
export function leaseYears(endsOn: string, today: string): number {
  const years = Number(endsOn.slice(0, 4)) - Number(today.slice(0, 4));
  return Math.max(0, endsOn.slice(5) < today.slice(5) ? years - 1 : years);
}

/** What a landlord still needs. `collects`: the agency collects rent for them. */
export function landlordItems(l: { kind: string; identityOn: string | null; abroad: boolean; taxApproval: string }, collects: boolean): OwnerItem[] {
  const items: OwnerItem[] = [
    { key: "identity", label: "Identity checked", help: `Check who ${l.kind === "COMPANY" ? "runs and owns the company" : "they are"}, and that they aren't on the UK sanctions list, before you act for them.`, status: l.identityOn ? ok(`Checked ${dayLabel(l.identityOn)}`) : missing() },
  ];
  if (l.abroad) {
    items.push({
      key: "tax",
      label: "Tax on rent paid abroad",
      help: "If you collect their rent, you take basic rate tax off it and pay HMRC every quarter, until HMRC tells you in writing that you needn't.",
      status: l.taxApproval ? ok("HMRC approved: no tax off") : collects ? missing("Take tax off: no HMRC approval") : none("You don't collect their rent"),
    });
  }
  return items;
}

export interface OwnershipFacts {
  market: string;
  tenure: string | null;
  provedOn: string | null;
  lenderConsent: string | null;
  freeholderConsent: string | null;
}
const consent = (c: string | null): Status => (c === "GIVEN" ? ok("Given") : c === "NONE" ? none("Not needed") : c === "ASKED" ? soon("Asked, no answer yet") : missing());

/** What a property's ownership still needs. */
export function ownershipItems(o: OwnershipFacts): OwnerItem[] {
  const items: OwnerItem[] = [{ key: "proof", label: "Proof they own it", help: "See the title register, and that the names on it match.", status: o.provedOn ? ok(`Seen ${dayLabel(o.provedOn)}`) : missing() }];
  if (o.market === "LET") {
    items.push({ key: "lender", label: "Mortgage lender's consent", help: "A mortgage that isn't buy to let usually needs the lender's consent to let.", status: consent(o.lenderConsent) });
    if (isLeasehold(o.tenure)) items.push({ key: "freeholder", label: "Freeholder's consent", help: "Many leases need the freeholder's consent to let. Check the lease.", status: consent(o.freeholderConsent) });
  }
  return items;
}

export interface AgreementFacts {
  signedOn: string | null;
  /** They can cancel: a person, not a company, who signed away from the office. */
  canCancel: boolean;
  startOn: string;
  fixedUntil: string | null;
  endedOn: string | null;
}
/** The last day of the 14 in which a consumer can cancel. */
export const cancelBy = (signedOn: string) => addDays(signedOn, 14);
export const isLive = (a: { endedOn: string | null }, today: string) => !a.endedOn || a.endedOn >= today;

/** What an agreement still needs. Nothing once it has ended. */
export function agreementItems(a: AgreementFacts, today: string): OwnerItem[] {
  if (!isLive(a, today)) return [];
  const signed: Status = a.signedOn ? ok(`Signed ${dayLabel(a.signedOn)}`) : a.startOn > today ? soon(`Before ${dayLabel(a.startOn)}`, a.startOn) : { state: "overdue", label: `Not signed, began ${dayLabel(a.startOn)}`, date: a.startOn };
  const items: OwnerItem[] = [{ key: "signed", label: "Signed agreement", help: "Your terms and fees, in writing and signed before you start.", status: signed }];
  if (a.signedOn && a.canCancel && cancelBy(a.signedOn) >= today) {
    items.push({ key: "cancel", label: "Time to cancel", help: "They signed away from your office, so they have 14 days to change their mind. Don't start work in that time unless they've asked you to in writing. It's longer if you didn't tell them about it.", status: soon(`They can cancel until ${dayLabel(cancelBy(a.signedOn))}`, cancelBy(a.signedOn)) });
  }
  if (a.endedOn) items.push({ key: "ends", label: "Ending", help: "It stops after this day.", status: soon(`Ends ${dayLabel(a.endedOn)}`, a.endedOn) });
  else if (a.fixedUntil && a.fixedUntil >= today) {
    items.push({ key: "fixed", label: "Fixed period", help: "It carries on after this unless one of you ends it. A good time to talk to them.", status: { state: a.fixedUntil <= addDays(today, SOON_DAYS) ? "soon" : "ok", label: `Runs to ${dayLabel(a.fixedUntil)}`, date: a.fixedUntil } });
  }
  return items;
}

export function matterStatus(m: { nextOn: string | null; closedOn: string | null }, today: string): Status {
  if (m.closedOn) return none(`Closed ${dayLabel(m.closedOn)}`);
  if (!m.nextOn) return none("No date");
  if (m.nextOn < today) return { state: "overdue", label: `Was due ${dayLabel(m.nextOn)}`, date: m.nextOn };
  return { state: m.nextOn <= addDays(today, SOON_DAYS) ? "soon" : "ok", label: dayLabel(m.nextOn), date: m.nextOn };
}

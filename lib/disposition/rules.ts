import { dayLabel, type Status } from "@/lib/compliance";
import { addDays } from "@/lib/time";

// An offer's way from coming in to let or sold. No database here.
//
// The rules come from these, read on 22 December 2026:
// - Rent: an agent can't accept more than the advertised rent.
//   https://www.gov.uk/government/publications/guide-to-the-renters-rights-act/guide-to-the-renters-rights-act
// - Holding deposit: a week's rent at most, and 15 days to sign unless both agree otherwise.
//   https://www.gov.uk/government/publications/tenant-fees-act-amended-by-the-renters-rights-act-2025/tenant-fees-act-2019-statutory-guidance-for-enforcement-authorities
// - Rent only after both have signed, and a month at most.
//   https://www.gov.uk/guidance/renting-out-your-property-guidance-for-landlords-and-letting-agents/rent-payments-and-deposits
// - Sales offers confirmed in writing within two working days: The Property
//   Ombudsman's code, for agents who belong to it.
//   https://www.tpos.co.uk/wp-content/uploads/2026/03/TPOE27-9-Code-of-Practice-for-Residential-Estate-Agents-A4-March-2026.pdf
// - Buyer's identity, by the time the seller accepts.
//   https://www.gov.uk/hmrc-internal-manuals/anti-money-laundering-guidance-for-supervised-businesses/amlg2200

export type Market = "SALE" | "LET";

export const STAGES = {
  OFFERED: { label: "Offer in", tone: "amber" },
  ACCEPTED: { label: "Agreed", tone: "blue" },
  COMPLETED: { label: "Completed", tone: "green" },
  DECLINED: { label: "Declined", tone: "slate" },
  WITHDRAWN: { label: "Withdrawn", tone: "slate" },
  FALLEN_THROUGH: { label: "Fell through", tone: "slate" },
} as const;
export type Stage = keyof typeof STAGES;
export const stageInfo = (s: string) => STAGES[s as Stage] ?? STAGES.OFFERED;
export const isOpen = (s: string) => s === "OFFERED" || s === "ACCEPTED";
export const doneWord = (market: string) => (market === "SALE" ? "Sold" : "Let");

export interface Step {
  key: string;
  label: string;
  help?: string;
}

export const STEPS: Record<Market, Step[]> = {
  LET: [
    { key: "holding", label: "Holding deposit taken", help: "A week's rent at most. Starts the 15 days to sign." },
    { key: "references", label: "References back" },
    { key: "rightToRent", label: "Right to rent checked", help: "Every adult, before they sign." },
    { key: "terms", label: "Written terms given", help: "Before they sign." },
    { key: "signed", label: "Agreement signed" },
    { key: "money", label: "First rent and deposit taken", help: "Rent only once everyone has signed, and a month at most." },
    { key: "inventory", label: "Inventory done" },
    { key: "keys", label: "Keys handed over" },
  ],
  SALE: [
    { key: "identity", label: "Buyer's identity checked", help: "Money laundering check: by the time the seller accepts." },
    { key: "funds", label: "Proof of funds seen" },
    { key: "solicitors", label: "Both solicitors instructed" },
    { key: "memorandum", label: "Memorandum of sale sent" },
    { key: "survey", label: "Survey done" },
    { key: "searches", label: "Searches back" },
    { key: "mortgage", label: "Mortgage offer in", help: "Tick it for a cash buyer too." },
    { key: "exchanged", label: "Contracts exchanged" },
  ],
};
export const stepsFor = (market: string) => STEPS[market === "SALE" ? "SALE" : "LET"];

/** The steps kept on a deal, as { key: day }. */
export function stepsDone(json: unknown): Record<string, string> {
  if (!json || typeof json !== "object" || Array.isArray(json)) return {};
  return Object.fromEntries(Object.entries(json).filter((e): e is [string, string] => typeof e[1] === "string"));
}

/** Two working days after a day. Bank holidays aren't known here, so near one it's early, never late. */
export function workingDaysAfter(day: string, n: number): string {
  let d = day;
  while (n > 0) {
    d = addDays(d, 1);
    const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) n--;
  }
  return d;
}

export interface DealLike {
  market: string;
  stage: string;
  offeredOn: string;
  toldOn: string | null;
  steps: Record<string, string>;
}

/** The next thing on a deal, and its deadline when it has one. */
export function nextOn(d: DealLike, today: string): Status | null {
  if (!isOpen(d.stage)) return null;
  const owner = d.market === "SALE" ? "seller" : "landlord";
  if (!d.toldOn) {
    if (d.market === "LET") return { state: "soon", label: `Tell the ${owner}`, date: null };
    const by = workingDaysAfter(d.offeredOn, 2);
    return { state: by < today ? "overdue" : "soon", label: `Tell the ${owner} by ${dayLabel(by)}`, date: by };
  }
  if (d.stage === "OFFERED") return { state: "none", label: `Waiting for the ${owner}`, date: null };
  if (d.market === "LET" && d.steps.holding && !d.steps.signed) {
    const by = addDays(d.steps.holding, 15);
    return { state: by < today ? "overdue" : by <= addDays(today, 5) ? "soon" : "ok", label: `Sign by ${dayLabel(by)}`, date: by };
  }
  const next = stepsFor(d.market).find((s) => !d.steps[s.key]);
  return next ? { state: "none", label: `Next: ${next.label.charAt(0).toLowerCase()}${next.label.slice(1)}`, date: null } : { state: "soon", label: d.market === "SALE" ? "Ready to complete" : "Ready to finish", date: null };
}

/** Why an offer can't be taken, or null when it can. */
export const offerProblem = (market: string, amount: number, price: number) => (market === "LET" && amount > price ? `The rent is advertised at £${price.toLocaleString("en-GB")}. It's against the law to accept more.` : null);

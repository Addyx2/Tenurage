import { isDay } from "@/lib/compliance";
import { toDate } from "@/lib/compliance-store";
import { isFileHref } from "@/lib/files/types";
import { toE164 } from "@/lib/integrations/phone";
import { toPence } from "@/lib/pounds";

import { AGREEMENT_KINDS, CONSENTS, evenShares, has, isLeasehold, LANDLORD_KINDS, MATTER_KINDS, MOST_OWNERS, percent, TENURES, toBp } from "./owners";

// Checks the forms for landlords, ownerships, agreements and other legal records.

type Values = Record<string, string>;
const text = (v: Values, k: string, max: number) => (v[k] ?? "").slice(0, max);
const HTTPS = /^https:\/\/[^\s]+\.[^\s]+$/i;
const badLink = (v: Values) => !!v.link && !isFileHref(v.link) && !(HTTPS.test(v.link) && v.link.length <= 1000);
const LINK_ERROR = "The document link must start with https://";
/** A day that has been: null when blank, undefined when it isn't a real one or hasn't come. */
const past = (day: string | undefined, today: string) => (!day ? null : isDay(day) && day <= today ? toDate(day) : undefined);

export function readLandlord(v: Values, today: string) {
  if (!has(LANDLORD_KINDS, v.kind)) return { error: "Choose a person or a company." };
  const name = text(v, "name", 200);
  if (!name) return { error: "Enter their name, as it is on the title." };
  const phone = v.phone ? toE164(v.phone) : null;
  if (v.phone && !phone) return { error: "That phone number doesn't look right, e.g. 07700 900123" };
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return { error: "That email address doesn't look right." };
  const company = v.kind === "COMPANY";
  const number = company ? text(v, "companyNumber", 20).replace(/\s/g, "").toUpperCase() : "";
  if (number && !/^([A-Z]{2}\d{6}|\d{6,8})$/.test(number)) return { error: "A company number is 8 characters, such as 01234567 or OC123456." };
  const identityOn = past(v.identityOn, today);
  if (identityOn === undefined) return { error: "Enter the day you checked their identity, today or earlier." };
  const abroad = v.abroad === "on";
  return {
    data: {
      kind: v.kind,
      name,
      companyNumber: number ? number.padStart(8, "0") : null,
      contact: company ? text(v, "contact", 120) : "",
      phone,
      email: v.email ? v.email.toLowerCase().slice(0, 120) : null,
      address: text(v, "address", 400),
      abroad,
      taxApproval: abroad ? text(v, "taxApproval", 80) : "",
      identityOn,
      notes: text(v, "notes", 2000),
    },
  };
}

/** Checks the ownership form. `owners` and `shares` are the rows, in order; blank shares split it evenly. */
export function readOwnership(v: Values, rows: { landlordId: string; share: string }[], today: string) {
  const owners = rows.filter((r) => r.landlordId);
  if (!owners.length) return { error: "Choose who owns it." };
  if (owners.length > MOST_OWNERS) return { error: `A title can name ${MOST_OWNERS} owners at most.` };
  if (new Set(owners.map((o) => o.landlordId)).size < owners.length) return { error: "The same owner is there twice." };
  let shares = evenShares(owners.length);
  if (owners.length > 1 && owners.some((o) => o.share)) {
    const typed = owners.map((o) => toBp(o.share));
    if (typed.some((s) => !s)) return { error: "Enter a share for every owner, or leave them all blank to split it evenly." };
    const total = typed.reduce<number>((a, b) => a + b!, 0);
    if (total !== 10_000) return { error: `The shares add up to ${percent(total)}. They need to make 100%.` };
    shares = typed as number[];
  }
  const tenure = v.tenure || null;
  if (tenure && !has(TENURES, tenure)) return { error: "Choose how the property is owned." };
  const held = owners.length === 1 ? "SOLE" : v.held === "COMMON" ? "COMMON" : "JOINT";
  if (held === "JOINT" && shares.some((s, i) => s !== evenShares(owners.length)[i])) return { error: "Joint tenants own it equally. Choose tenants in common for different shares." };
  const provedOn = past(v.provedOn, today);
  if (provedOn === undefined) return { error: "Enter the day you saw the proof, today or earlier." };
  const leasehold = isLeasehold(tenure);
  if (leasehold && v.leaseEndsOn && !isDay(v.leaseEndsOn)) return { error: "Enter a real day for when the lease ends." };
  if (badLink(v)) return { error: LINK_ERROR };
  const agreed = (k: string) => (has(CONSENTS, v[k]) ? v[k]! : null);
  return {
    data: {
      tenure,
      held,
      titleNumber: text(v, "titleNumber", 40).replace(/\s/g, "").toUpperCase(),
      provedOn,
      leaseEndsOn: leasehold ? toDate(v.leaseEndsOn || null) : null,
      freeholder: leasehold ? text(v, "freeholder", 200) : "",
      lenderConsent: agreed("lenderConsent"),
      freeholderConsent: leasehold ? agreed("freeholderConsent") : null,
      link: v.link || null,
      notes: text(v, "notes", 2000),
    },
    owners: owners.map((o, i) => ({ landlordId: o.landlordId, shareBp: shares[i]! })),
  };
}

export function readAgreement(v: Values, market: string, today: string) {
  const kind = AGREEMENT_KINDS[has(AGREEMENT_KINDS, v.kind) ? v.kind : ""];
  if (!kind || kind.market !== market) return { error: `Choose a kind for a property ${market === "LET" ? "to let" : "for sale"}.` };
  if (!isDay(v.startOn ?? "")) return { error: "Enter the day it starts." };
  const startOn = v.startOn!;
  const signedOn = past(v.signedOn, today);
  if (signedOn === undefined) return { error: "Enter the day it was signed, today or earlier, or leave it blank until it is." };
  if (v.fixedUntil && (!isDay(v.fixedUntil) || v.fixedUntil < startOn)) return { error: "The fixed period has to end after it starts." };
  const noticeDays = v.noticeDays ? Number(v.noticeDays) : null;
  if (noticeDays !== null && (!Number.isInteger(noticeDays) || noticeDays < 0 || noticeDays > 730)) return { error: "Enter the notice in days, up to 730." };
  const feeBp = v.fee ? toBp(v.fee) : null;
  if (v.fee && feeBp === null) return { error: "Enter the fee as a percentage, such as 12." };
  const feePence = v.feeFixed ? toPence(v.feeFixed) : null;
  if (v.feeFixed && feePence === null) return { error: "Enter the fixed fee as an amount, such as £350." };
  const repairLimitPence = v.kind === "MANAGED" && v.repairLimit ? toPence(v.repairLimit) : null;
  if (v.kind === "MANAGED" && v.repairLimit && repairLimitPence === null) return { error: "Enter the repair limit as an amount, such as £250." };
  if (badLink(v)) return { error: LINK_ERROR };
  return { data: { kind: v.kind!, signedOn, signedAway: v.signedAway === "on", startOn: toDate(startOn)!, fixedUntil: toDate(v.fixedUntil || null), noticeDays, feeBp, feePence, repairLimitPence, link: v.link || null, notes: text(v, "notes", 2000) } };
}

export function readMatter(v: Values) {
  if (!has(MATTER_KINDS, v.kind)) return { error: "Choose what it is." };
  const title = text(v, "title", 160);
  if (!title) return { error: "Give it a name." };
  if (v.nextOn && !isDay(v.nextOn)) return { error: "Enter a real day for the next date." };
  if (badLink(v)) return { error: LINK_ERROR };
  return { data: { kind: v.kind, title, nextOn: toDate(v.nextOn || null), nextWhat: text(v, "nextWhat", 160), reference: text(v, "reference", 80), link: v.link || null, notes: text(v, "notes", 4000) } };
}

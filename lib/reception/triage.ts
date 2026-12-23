// Reception's triage: what an enquiry is about, whether it's urgent, and who
// should pick it up. The assistant takes what it can answer from Tenurage's
// records (viewings, what's available); Teamline, the agency's own people,
// takes anything that needs judgement or a promise. When it isn't clear, a
// person gets it. Plain rules, so the same message always goes the same way.

import { displayPhone } from "@/lib/integrations/phone";

/** What the agency's own people are called, everywhere people see it. */
export const TEAMLINE = "Teamline";

export type Kind = "viewing" | "search" | "offer" | "question" | "repair" | "complaint" | "valuation" | "cancellation" | "other";
export type Pick = "AI" | "TEAM";

export interface Triage {
  kind: Kind;
  urgent: boolean;
  pick: Pick;
  reason: string;
}

export const KIND_LABEL: Record<Kind, string> = {
  viewing: "Viewing",
  search: "Looking for a home",
  offer: "Offer",
  question: "Property question",
  repair: "Repair",
  complaint: "Complaint",
  valuation: "Landlord or seller",
  cancellation: "Viewing change",
  other: "General",
};

/** Who an enquiry is from, as well as Tenurage knows. */
export const nameOf = (e: { name: string; phone: string | null; email: string | null; applicant?: { firstName: string; lastName: string } | null }) => (e.applicant ? `${e.applicant.firstName} ${e.applicant.lastName}` : e.name || (e.phone ? displayPhone(e.phone) : null) || e.email || "Someone");

const DANGER = /\b(gas (leak|smell)|smell(s|ing)? (of )?gas|carbon monoxide|fire|flood(ed|ing)?|burst pipe|no (heating|hot water|electric(ity)?|power)|sparking|ceiling (has |is )?(collaps|com)\w*|break[- ]?in|broken into|locked out|unsafe|emergency)\b/i;
const SAFE_FIRE = /\b(fire ?place|fire (door|alarm|escape|exit|safety)|log fire|open fire)s?\b/gi;
const PERSON = /\b(call me|ring me|phone me|give me a (call|ring)|(speak|talk) (to|with) (someone|somebody|a (real )?(person|human)|the manager|an agent)|real person|human)\b/i;

// First match wins, so what a person must handle comes before what the assistant can answer.
const RULES: { kind: Kind; pick: Pick; reason: string; test: RegExp }[] = [
  { kind: "complaint", pick: "TEAM", reason: "A complaint needs a person", test: /\b(complain(t|ts|ing)?|ombudsman|redress|solicitor|legal action|disgust(ed|ing)|unacceptable|appalling|refund|discriminat\w+)\b/i },
  { kind: "repair", pick: "TEAM", reason: "Repairs need someone to arrange them", test: /\b(leak(s|ing)?|drip(s|ping)?|boiler|mou?ld|damp|broken|(not|isn't|aren't|stopped) working|keeps? (beeping|tripping|cutting out)|repairs?|burst|blocked (sink|drain|toilet)|no (heating|hot water|electric(ity)?|power)|infestation|mice|rats|gas (leak|smell)|smell(s|ing)? (of )?gas)\b/i },
  { kind: "offer", pick: "TEAM", reason: "Only your team can discuss an offer", test: /\b((make|put in|submit|place|increase|made) (an |my |our )?offer|(like|want) to offer|my offer|our offer|offer(ing|ed)? (of )?£?\d|negotiable|asking price)\b/i },
  { kind: "valuation", pick: "TEAM", reason: "A possible new landlord or seller", test: /\b(valuations?|(sell|selling|let|letting|rent|renting) (out )?(my|our) (\w+ )?(house|home|flat|property|place|apartment|bungalow)|i('m| am) a landlord|market appraisal|manage my)\b/i },
  { kind: "other", pick: "TEAM", reason: "Tenancy and legal matters need a person", test: /\b(deposit|evict\w*|section (8|21|13)|notice (period|to)|tenancy agreement|rent (arrears|increase)|references?|referencing|right to rent)\b/i },
  { kind: "cancellation", pick: "TEAM", reason: "A booking needs changing", test: /\b(cancel(led|ling)?|resched\w+|rearrang\w+|can't make (it|my|the))\b/i },
  { kind: "viewing", pick: "AI", reason: "Can check free viewing times", test: /\b(viewings?|(can|could|may) (i|we) (view|visit|see)|(like|love|want|hoping|keen) to (view|visit|see)|view (it|the|this|that)|(see|visit|look (at|round|around)) (it|the|this|that)|come (and|to) see|book (a|an) (time|slot|appointment)|slots?)\b/i },
  { kind: "question", pick: "AI", reason: "Can answer from the property's details", test: /\b(still available|is (it|this|that|the .{1,40}) (available|furnished|unfurnished)|how much|bills|pets?|dogs?|cats?|parking|garden|furnished|unfurnished|council tax|epc|square f(ee|oo)t)\b/i },
  { kind: "search", pick: "AI", reason: "Can match them to what's available", test: /\b(looking (for|to (rent|buy|move))|searching for|need (a|to find)|(rent|buy) (a|an)|interested in|anything (available|in)|what (have|do) you (got|have)|\d ?-?bed(room)?s?)\b/i },
];

/** `kind` is given when whoever took the message already knows what it is. */
export function triage(text: string, known?: Kind): Triage {
  // Phones type a curly apostrophe.
  const message = text.replace(/[\u2018\u2019]/g, "'");
  const urgent = DANGER.test(message.replace(SAFE_FIRE, ""));
  const rule = known ? RULES.find((r) => r.kind === known && r.pick === "TEAM") : RULES.find((r) => r.test.test(message));
  const kind = known ?? rule?.kind ?? (urgent ? "repair" : "other");
  if (urgent) return { kind, urgent, pick: "TEAM", reason: "Sounds urgent" };
  if (known) return { kind, urgent, pick: "TEAM", reason: rule?.reason ?? "Swarmp Push couldn't answer it" };
  if (PERSON.test(message)) return { kind, urgent, pick: "TEAM", reason: "Asked for a person" };
  return { kind, urgent, pick: rule?.pick ?? "TEAM", reason: rule?.reason ?? "Not clear what they need" };
}

/** The property an enquiry names: "14 Cotham Grove", or just "Cotham Grove" when only one is on that street. */
export function propertyMentioned<P extends { address: string }>(message: string, properties: P[]): P | null {
  const text = ` ${message.toLowerCase().replace(/[^a-z0-9£]+/g, " ")} `;
  const line = (p: P) => p.address.split(",")[0]!.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const has = (words: string) => words.length > 3 && text.includes(` ${words} `);
  const whole = properties.filter((p) => has(line(p)));
  if (whole.length) return whole.length === 1 ? whole[0]! : null;
  const road = (p: P) => line(p).replace(/^((flat|apartment|unit) \w+ )?\d+\w? /, "");
  const onRoad = properties.filter((p) => road(p).includes(" ") && has(road(p)));
  if (onRoad.length !== 1) return null;
  // "20 Cotham Grove" isn't our number 14.
  const number = text.match(new RegExp(` (\\d+[a-z]?) ${road(onRoad[0]!)} `));
  return number ? null : onRoad[0]!;
}

/** Enquiries from someone who might want the place, not about a repair or a complaint. */
export const INTEREST = ["viewing", "search", "offer", "question", "other"];

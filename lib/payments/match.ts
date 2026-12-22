// Working out whose rent a payment is, from who paid, what they wrote and how
// much. No database here. Swarmp only matches by itself when the amount is
// right and something else points to the same tenancy; the rest it suggests.

export interface Payable {
  id: string;
  tenants: string;
  address: string;
  postcode: string;
  rentPence: number;
  owedPence: number;
}
export interface Incoming {
  payer: string;
  reference: string;
  amountPence: number;
}
/** Tenancies a payer's money went to before, and how much it was each time. */
export type Known = Map<string, Map<string, Set<number>>>;

const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const FILLER = new Set(["rent", "payment", "ref", "from", "the", "and", "faster", "payments", "fpi", "bgc", "receipt", "credit", "transfer", "standing", "order", "sto", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec", "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december"]);

/** Who paid, the same from month to month: no dates, numbers or bank words. */
export const payerKey = (p: Pick<Incoming, "payer" | "reference">): string => {
  const key = words(p.payer || p.reference).filter((w) => !/\d/.test(w) && !FILLER.has(w)).join(" ");
  return key.length >= 4 ? key : "";
};

const surnames = (tenants: string) => tenants.split(/\s*(?:,|&|\band\b)\s*/i).map((n) => words(n).at(-1) ?? "").filter((n) => n.length >= 3);

export interface Suggestion {
  tenancyId: string;
  score: number;
  /** Why, in words: "Name", "Address", "Right amount", "Paid before". */
  why: string[];
  sure: boolean;
}

export function suggest(p: Incoming, tenancies: Payable[], known: Known): Suggestion[] {
  const said = words(`${p.payer} ${p.reference}`);
  const has = new Set(said);
  const run = said.join("");
  const before = known.get(payerKey(p));
  return tenancies
    .map((t): Suggestion => {
      const why: string[] = [];
      let score = 0;
      const [number, street] = [/^\W*(?:flat\s+)?(\d+[a-z]?)\b/i.exec(t.address)?.[1]?.toLowerCase(), words(t.address.split(",")[0]!).find((w) => w.length >= 4 && !/\d/.test(w) && w !== "flat")];
      const name = surnames(t.tenants).some((n) => has.has(n));
      const place = (!!number && !!street && has.has(street) && has.has(number)) || (!!t.postcode && !!number && has.has(number) && run.includes(words(t.postcode).join("")));
      const paid = before?.get(t.id);
      const amount = p.amountPence === t.rentPence || (t.owedPence > 0 && p.amountPence === t.owedPence);
      if (paid) { score += 4; why.push("Paid before"); }
      if (name) { score += 3; why.push("Name"); }
      if (place) { score += 3; why.push("Address"); }
      if (amount) { score += 2; why.push("Right amount"); }
      // Someone who pays for several tenancies, such as a council, has to be told apart by more.
      const onlyTheirs = !!paid && before!.size === 1;
      const sure = (amount && (name || place || onlyTheirs)) || (onlyTheirs && paid.has(p.amountPence));
      return { tenancyId: t.id, score, why, sure };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** The one tenancy it must be, or null when a person should look. */
export function certain(suggestions: Suggestion[]): Suggestion | null {
  const [best, next] = suggestions;
  if (!best?.sure || (next && next.score === best.score)) return null;
  // Two that are each likely on their own: leave it to someone.
  return suggestions.filter((s) => s.sure).length === 1 ? best : null;
}

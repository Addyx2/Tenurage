// Which records are the same person. Kept apart from the database so it can be tested alone.

export type RecordType = "applicant" | "tenancy" | "landlord" | "partner" | "contact";
export const GROUPS = {
  enquiring: "Enquiring",
  looking: "Looking",
  applicants: "Applicants",
  tenants: "Tenants",
  landlords: "Landlords",
  partners: "Partners",
} as const;
export type Group = keyof typeof GROUPS;

/** One record somewhere in Tenurage that holds a person's details. */
export interface Held {
  type: RecordType;
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  /** What they are to the agency: "Tenant at 3 Ashley Hill". */
  role: string;
  group: Group;
  /** The record's own page. */
  href: string;
  /** When they were last in touch, or someone last worked on it. */
  lastAt: Date;
  /** Kept only for as long as it's useful, so someone should look at it now and then. */
  reviewed: boolean;
  /** They've texted STOP, going by this record. */
  stopped: boolean;
  /** When they agreed to marketing texts, and how. */
  marketingAt: Date | null;
  marketingHow: string;
}

export interface DirectoryPerson {
  /** "applicant-<id>": the first of their records. */
  key: string;
  name: string;
  phone: string | null;
  email: string | null;
  held: Held[];
  lastAt: Date;
  stopped: boolean;
  /** When and how they agreed to marketing texts, or null if they haven't. */
  marketing: { at: Date; how: string } | null;
  /** Nobody has been in touch with them, or checked them, for REVIEW_MONTHS. */
  due: boolean;
}

/** After this long without contact, the Directory asks if someone is still needed. Tenurage's own choice: UK GDPR sets no number, only "no longer than necessary". */
export const REVIEW_MONTHS = 12;

export const keyOf = (h: Pick<Held, "type" | "id">) => `${h.type}-${h.id}`;

const words = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter((w) => w && w !== "and");

/** "Grace", "Grace Lin" and "Grace Lin and Owen Price" can be one person; "Owen" and "Grace" can't. No name could be anyone. */
export function couldBeSame(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  const [few, many] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  return few.every((w) => many.has(w));
}

/** What someone is to the agency, in a line. Having once enquired goes without saying for a tenant. */
export function rolesOf(p: Pick<DirectoryPerson, "held">): string {
  const known = p.held.filter((h) => h.type !== "contact");
  return [...new Set((known.length ? known : p.held).map((h) => h.role))].join(", ");
}

/** Joins records with the same number or email, and a name that fits, into people. The first record names them. */
export function joinUp(records: Held[], now = new Date()): DirectoryPerson[] {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - REVIEW_MONTHS);
  const people: Held[][] = [];
  const by = new Map<string, Held[][]>();
  for (const r of records) {
    const handles = [r.phone, r.email?.toLowerCase()].filter((h): h is string => !!h);
    let person = handles.flatMap((h) => by.get(h) ?? []).find((p) => p.every((o) => couldBeSame(o.name, r.name)));
    if (person) person.push(r);
    else people.push((person = [r]));
    for (const h of handles) {
      const there = by.get(h) ?? [];
      if (!there.includes(person)) by.set(h, [...there, person]);
    }
  }
  return people.map((held) => {
    const agreed = held.find((h) => h.marketingAt);
    const lastAt = new Date(Math.max(...held.map((h) => h.lastAt.getTime())));
    return {
      key: keyOf(held[0]!),
      name: held.find((h) => h.name)?.name ?? "",
      phone: held.find((h) => h.phone)?.phone ?? null,
      email: held.find((h) => h.email)?.email ?? null,
      held,
      lastAt,
      stopped: held.some((h) => h.stopped),
      marketing: agreed ? { at: agreed.marketingAt!, how: agreed.marketingHow } : null,
      due: held.every((h) => h.reviewed) && lastAt < cutoff,
    };
  });
}

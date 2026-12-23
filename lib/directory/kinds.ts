/** What someone in the Directory is to the agency, when they aren't an applicant, tenant, landlord or partner. */
export const CONTACT_KINDS = {
  enquiry: "Enquirer",
  owner: "Might let or sell",
  neighbour: "Neighbour",
  other: "Other contact",
} as const;
export type ContactKind = keyof typeof CONTACT_KINDS;
export const isContactKind = (k: string): k is ContactKind => Object.hasOwn(CONTACT_KINDS, k);
export const contactRole = (k: string) => (isContactKind(k) ? CONTACT_KINDS[k] : CONTACT_KINDS.other);

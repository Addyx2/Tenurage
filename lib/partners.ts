/** The kinds of outside people and firms an agency works with. */
export const PARTNER_KINDS = {
  contractor: { label: "Contractor", many: "Contractors" },
  solicitor: { label: "Solicitor", many: "Solicitors" },
  referencing: { label: "Referencing", many: "Referencing" },
  inventory: { label: "Inventory clerk", many: "Inventory clerks" },
  mortgage: { label: "Mortgage adviser", many: "Mortgage advisers" },
  photographer: { label: "Photographer", many: "Photographers" },
  other: { label: "Other", many: "Other" },
} as const;

export type PartnerKind = keyof typeof PARTNER_KINDS;
export const isPartnerKind = (k: string | undefined): k is PartnerKind => !!k && Object.hasOwn(PARTNER_KINDS, k);

/** What they do: the office's own words, or the kind. */
export const partnerTrade = (p: { kind: string; trade: string }) => p.trade || (isPartnerKind(p.kind) ? PARTNER_KINDS[p.kind].label : "Partner");

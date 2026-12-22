// Who runs Tenurage, as shown on the privacy policy and terms. UK law wants
// the registered name, number and address on a company's website, and a privacy
// policy has to say who to contact. Until every detail here is filled in, both
// pages stay off the live site and nothing links to them.

export const COMPANY = {
  name: "Aultrum Technologies Ltd",
  /** Companies House number, 8 characters. */
  number: "",
  /** Registered office address, on one line. */
  address: "",
  /** Where people write about privacy, complaints and the terms. Someone must read it. */
  email: "",
  /** ICO data protection fee registration number, e.g. "ZB123456". Leave empty until there is one. */
  ico: "",
};

/** Change this when either page changes. Sign-up records which version was agreed to. */
export const LEGAL_UPDATED = "22 December 2026";

export const legalReady = Boolean(COMPANY.name && COMPANY.number && COMPANY.address && COMPANY.email);

/** Where Enterprise enquiries go. Null until there's an address, and then no page offers one. */
export const salesEmail = () => process.env.SALES_EMAIL?.trim() || COMPANY.email || null;

/** Drafts can be read on previews and locally, never on the live site. */
export const legalVisible = legalReady || process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development";

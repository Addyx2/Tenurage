/** The sidebar's sections, and which of them someone has folded away. Kept in a cookie, so the page arrives already folded. */
export const SECTIONS = ["cornerstone", "operations", "admin"] as const;
export type SectionId = (typeof SECTIONS)[number];

export const NAV_COOKIE = "tenurage-nav";

/** What's folded, from the cookie. Until someone chooses, Admin is: it's for setting up, not for every day. */
export function readClosed(cookie: string | undefined): SectionId[] {
  if (cookie === undefined) return ["admin"];
  const ids = cookie.split(".");
  return SECTIONS.filter((s) => ids.includes(s));
}

export const writeClosed = (closed: SectionId[]) => closed.join(".") || "none";

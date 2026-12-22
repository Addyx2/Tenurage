/** The three places a property can be, as Listings sees it. */
export const LISTING_TABS = [
  { key: "market", label: "On the market" },
  { key: "agreed", label: "Agreed" },
  { key: "off", label: "Off the market" },
] as const;

export function listingTab(status: string): (typeof LISTING_TABS)[number]["key"] {
  if (status === "AVAILABLE") return "market";
  return status === "UNDER_OFFER" || status === "LET_AGREED" ? "agreed" : "off";
}

/** What an advert still lacks, and where on the property's page to add it. */
export function listingGaps(p: { photos: string[]; summary: string; features: string[] }): { label: string; at: string }[] {
  return [
    ...(p.photos.length ? [] : [{ label: "No photos", at: "#media" }]),
    ...(p.summary.trim() ? [] : [{ label: "No description", at: "/edit" }]),
    ...(p.features.length ? [] : [{ label: "No features", at: "/edit" }]),
  ];
}

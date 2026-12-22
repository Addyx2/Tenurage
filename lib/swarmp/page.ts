import { prisma } from "@/lib/db";
import { inDirectory } from "@/lib/directory/people";

// What the person has open while they talk to Swarmp, so "text them" or "book
// it in" needs no explaining. Only the address comes from the browser; the
// record is looked up in their own agency.

type Look = (agencyId: string, id: string, rest: string[]) => Promise<string | null>;
const address = { property: { select: { address: true } } } as const;

const assetOrList: (agencyId: string, propertyId: string, assetId?: string) => Promise<string | null> = async (agencyId, propertyId, assetId) => {
  const p = await prisma.property.findFirst({ where: { id: propertyId, agencyId }, select: { address: true, assets: { where: { id: assetId ?? "" }, select: { name: true } } } });
  if (!p) return null;
  return p.assets[0] ? `${p.assets[0].name} (assetId ${assetId}) in Assets at ${p.address} (propertyId ${propertyId})` : `Assets at ${p.address} (propertyId ${propertyId})`;
};

const RECORDS: Record<string, Look> = {
  properties: async (agencyId, id, rest) => rest[0] === "assets" ? assetOrList(agencyId, id, rest[1]) : prisma.property.findFirst({ where: { id, agencyId } }).then((p) => p && `the property ${p.address} (propertyId ${id})`),
  applicants: async (agencyId, id) => prisma.applicant.findFirst({ where: { id, agencyId } }).then((a) => a && `the applicant ${a.firstName} ${a.lastName} (applicantId ${id})`),
  listings: async (agencyId, id) => prisma.property.findFirst({ where: { id, agencyId } }).then((p) => p && `who's interested in ${p.address} (propertyId ${id})`),
  partners: async (agencyId, id) => prisma.partner.findFirst({ where: { id, agencyId } }).then((p) => p && `the partner ${p.name} (partnerId ${id})`),
  directory: async (agencyId, key) => inDirectory(agencyId, key).then((p) => p && `${p.name || "someone with no name"} in the Directory (person ${key.replace("-", ":")})`),
  reception: async (agencyId, id) => prisma.enquiry.findFirst({ where: { id, agencyId } }).then((e) => e && `an enquiry from ${e.name || "someone"} (enquiryId ${id})`),
  maintenance: async (agencyId, id) => prisma.repair.findFirst({ where: { id, agencyId }, include: address }).then((r) => r && `the repair "${r.title}" at ${r.property.address} (repairId ${id})`),
  legals: async (agencyId, id) => prisma.tenancy.findFirst({ where: { id, agencyId }, include: address }).then((t) => t && `${t.tenants}'s tenancy at ${t.property.address} (tenancyId ${id})`),
  payments: async (agencyId, id) => prisma.tenancy.findFirst({ where: { id, agencyId }, include: address }).then((t) => t && `the rent for ${t.tenants}'s tenancy at ${t.property.address} (tenancyId ${id})`),
  disposition: async (agencyId, id) => prisma.deal.findFirst({ where: { id, agencyId }, include: address }).then((d) => d && `${d.name}'s offer on ${d.property.address} (offerId ${id})`),
  docs: async (agencyId, id) => prisma.document.findFirst({ where: { id, agencyId } }).then((d) => d && `the document "${d.title}" (documentId ${id})`),
  files: async (agencyId, id) => prisma.file.findFirst({ where: { id, agencyId, status: "READY" } }).then((f) => f && `the file "${f.name}" (fileId ${id})`),
};

/** Legals has pages of its own under it; anything else there is a tenancy. */
const LEGALS: Record<string, Look> = {
  landlords: async (agencyId, id) => prisma.landlord.findFirst({ where: { id, agencyId } }).then((l) => l && `the landlord ${l.name} (landlordId ${id})`),
  ownerships: async (agencyId, id) => prisma.property.findFirst({ where: { id, agencyId } }).then((p) => p && `who owns ${p.address} (propertyId ${id})`),
  agreements: async (agencyId, id) => prisma.agreement.findFirst({ where: { id, agencyId }, include: { ...address, landlord: { select: { name: true } } } }).then((a) => a && `the agreement with ${a.landlord.name} for ${a.property.address} (landlordId ${a.landlordId}, propertyId ${a.propertyId})`),
  other: async (agencyId, id) => prisma.legalMatter.findFirst({ where: { id, agencyId } }).then((m) => m && `the legal record "${m.title}"`),
};

const PAGES: Record<string, string> = { today: "Today", properties: "Properties", assets: "Assets", listings: "Listings", teamline: "Teamline", partners: "Partners", directory: "the Directory", calendar: "the Calendar", reception: "Reception", maintenance: "Maintenance", compliance: "Compliance", legals: "Legals", payments: "Payments", disposition: "Disposition", applicants: "Applicants", push: "Swarmp Push", docs: "Docs", cornerstone: "Docs in Cornerstone", integrations: "Integrations", settings: "Settings", import: "Import", account: "their account", accounts: "Billing", skills: "Skills", walkthroughs: "Walkthroughs" };

/** "the property 14 Cotham Grove (propertyId …), in Properties", or null when there's nothing worth saying. */
export async function onScreen(agencyId: string, page: string | undefined): Promise<string | null> {
  if (!page || page.length > 200 || !/^\/[\w\-/]*$/.test(page)) return null;
  const [area, ...rest] = page.split("/").filter(Boolean);
  if (!area || !Object.hasOwn(PAGES, area)) return null;
  const [look, id] = area === "legals" && rest[0] && Object.hasOwn(LEGALS, rest[0]) ? [LEGALS[rest[0]], rest[1]] : area === "docs" && rest[0] === "files" ? [RECORDS.files, rest[1]] : [Object.hasOwn(RECORDS, area) ? RECORDS[area] : undefined, rest[0]];
  const record = look && id && id !== "new" ? await look(agencyId, id, rest.slice(1)) : null;
  return record ? `${record}, in ${PAGES[area]}` : PAGES[area]!;
}

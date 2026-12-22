import { prisma } from "@/lib/db";

/** What a legal record can be about: any property, and landlords the agency acts for (or `keep`, already on it). */
export async function matterChoices(agencyId: string, keep?: string | null) {
  const [properties, landlords] = await Promise.all([
    prisma.property.findMany({ where: { agencyId }, select: { id: true, address: true }, orderBy: { address: "asc" } }),
    prisma.landlord.findMany({ where: { agencyId, OR: [{ archivedAt: null }, ...(keep ? [{ id: keep }] : [])] }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { properties, landlords };
}

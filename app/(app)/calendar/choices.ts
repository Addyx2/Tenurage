import { prisma } from "@/lib/db";

/** What an appointment can be about. Someone or something no longer in use stays listed if the appointment already has it. */
export async function eventChoices(agencyId: string, now: { propertyId?: string | null; partnerId?: string | null; userId?: string | null } = {}) {
  const [properties, partners, people] = await Promise.all([
    prisma.property.findMany({ where: { agencyId, OR: [{ status: { not: "WITHDRAWN" } }, { id: now.propertyId ?? "" }] }, select: { id: true, address: true }, orderBy: { address: "asc" } }),
    prisma.partner.findMany({ where: { agencyId, OR: [{ archivedAt: null }, { id: now.partnerId ?? "" }] }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { agencyId, OR: [{ deactivatedAt: null }, { id: now.userId ?? "" }] }, select: { id: true, firstName: true, lastName: true }, orderBy: { firstName: "asc" } }),
  ]);
  return {
    properties: properties.map((p) => ({ id: p.id, label: p.address })),
    partners: partners.map((p) => ({ id: p.id, label: p.name })),
    people: people.map((p) => ({ id: p.id, label: `${p.firstName} ${p.lastName}` })),
  };
}

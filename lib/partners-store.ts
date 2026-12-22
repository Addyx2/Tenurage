import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { readPartner } from "@/lib/partners";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";

/** Adds a partner, or saves changes to one when the values have its recordId. */
export async function savePartner(by: Actor, values: Record<string, string>): Promise<Saved> {
  const read = readPartner(values);
  if ("error" in read) return wrong(read.error);
  const id = values.recordId ?? "";
  if (id && !(await prisma.partner.findFirst({ where: { id, agencyId: by.agencyId }, select: { id: true } }))) return wrong("That partner isn't there any more.");
  const partner = id ? await prisma.partner.update({ where: { id }, data: read.data }) : await prisma.partner.create({ data: { agencyId: by.agencyId, ...read.data } });
  await recordAudit(by, { action: id ? "partner.update" : "partner.create", summary: `${id ? "Edited" : "Added"} partner ${partner.name}`, targetType: "partner", targetId: partner.id });
  return { ok: true, id: partner.id };
}

/** Stops using a partner, or starts again. What refers to them is kept. */
export async function archivePartner(by: Actor, id: string, archive: boolean): Promise<Saved> {
  const r = await prisma.partner.updateMany({ where: { id, agencyId: by.agencyId }, data: { archivedAt: archive ? new Date() : null } });
  if (!r.count) return wrong("That partner isn't there any more.");
  await recordAudit(by, { action: archive ? "partner.archive" : "partner.restore", summary: `${archive ? "Stopped" : "Started"} using a partner`, targetType: "partner", targetId: id });
  return { ok: true, id };
}

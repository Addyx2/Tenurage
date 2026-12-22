import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { wrong, type Actor, type Saved } from "@/lib/swarmp/action";

import { directory, inDirectory } from "./people";
import type { RecordType } from "./match";

// Marketing texts go only to people who've agreed to them (the Privacy and
// Electronic Communications Regulations). Marketing is anything that promotes
// a home or the agency's services. What someone is already dealing with the
// agency about isn't: their viewing, tenancy, rent, repair, or an answer to
// something they asked. Agreement is kept on every record of theirs, with
// when and how, and found the same way the Directory finds the person.

export const NOT_AGREED = "hasn't agreed to marketing texts";

/** Whether someone may be texted marketing. The key is any of their records, as the Directory has it. */
export async function mayMarketTo(agencyId: string, key: string | undefined): Promise<boolean> {
  return !!key && !!(await inDirectory(agencyId, key))?.marketing;
}

/** The applicants who've agreed to marketing texts. */
export async function agreedApplicants(agencyId: string): Promise<Set<string>> {
  return new Set((await directory(agencyId)).filter((p) => p.marketing).flatMap((p) => p.held.filter((h) => h.type === "applicant").map((h) => h.id)));
}

/** Records that someone agreed, and how, or with null that they no longer do. */
export async function setMarketing(by: Actor, key: string, how: string | null): Promise<Saved> {
  const { agencyId } = by;
  const p = await inDirectory(agencyId, key);
  if (!p) return wrong("They aren't in the Directory any more.");
  const said = how?.trim().slice(0, 200) ?? "";
  if (how !== null && !said) return wrong("Say how they agreed, e.g. ticked the box on the website form.");
  const data = { marketingAt: how === null ? null : new Date(), marketingHow: said };
  const where = (type: RecordType) => ({ agencyId, id: { in: p.held.filter((h) => h.type === type).map((h) => h.id) } });
  await prisma.$transaction([
    prisma.applicant.updateMany({ where: where("applicant"), data }),
    prisma.tenancy.updateMany({ where: where("tenancy"), data }),
    prisma.landlord.updateMany({ where: where("landlord"), data }),
    prisma.partner.updateMany({ where: where("partner"), data }),
    prisma.contact.updateMany({ where: where("contact"), data }),
  ]);
  await recordAudit(by, { action: how === null ? "marketing.withdrawn" : "marketing.agreed", summary: how === null ? "Recorded that someone doesn't want marketing" : "Recorded that someone agreed to marketing texts", targetType: p.held[0]!.type, targetId: p.held[0]!.id });
  return { ok: true, id: p.key };
}

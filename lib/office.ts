import type { Tool } from "@/lib/ai";
import { ASSISTANT } from "@/lib/assistant";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { directory, searchPeople } from "@/lib/directory/people";
import { money } from "@/lib/matching";
import { shape, str } from "@/lib/schema";
import { refused, type Actor, type Change, type OfficeCtx, type Outcome } from "@/lib/swarmp/action";
import { appChanges, appReads, withApps } from "@/lib/swarmp/actions/apps";
import { assetChanges, assetReads } from "@/lib/swarmp/actions/assets";
import { calendarChanges, calendarReads } from "@/lib/swarmp/actions/calendar";
import { dispositionChanges, dispositionReads } from "@/lib/swarmp/actions/disposition";
import { docChanges, docReads, DRAFT_TOOL, WRITE_TOOL } from "@/lib/swarmp/actions/docs";
import { FILE_TOOL, fileChanges, fileReads } from "@/lib/swarmp/actions/files";
import { legalChanges, legalReads } from "@/lib/swarmp/actions/legals";
import { maintenanceChanges, maintenanceReads } from "@/lib/swarmp/actions/maintenance";
import { paymentChanges, paymentReads } from "@/lib/swarmp/actions/payments";
import { peopleChanges, peopleReads } from "@/lib/swarmp/actions/people";
import { propertyChanges, propertyReads } from "@/lib/swarmp/actions/properties";
import { receptionChanges, receptionReads } from "@/lib/swarmp/actions/reception";
import { REPORT_TOOL } from "@/lib/swarmp/actions/reports";
import { skillChanges, skillReads } from "@/lib/swarmp/actions/skills";
import { teamChanges } from "@/lib/swarmp/actions/team";
import { teamlineChanges, teamlineReads } from "@/lib/swarmp/actions/teamline";
import { viewingChanges, viewingReads } from "@/lib/swarmp/actions/viewings";
import { walkthroughReads } from "@/lib/swarmp/actions/walkthroughs";

export type { Change, OfficeCtx, Outcome };
export { DRAFT_TOOL, FILE_TOOL, REPORT_TOOL, withApps, WRITE_TOOL };

// Everything Swarmp can look up or do in Tenurage, for whoever is asking.
// Look-ups run at once. Changes are proposals: Swarmp shows Approve and
// Decline, and Swarmp Push holds them for YES and a code. Reception runs a few
// of them as Swarmp itself (swarmpCtx). To add one, write it in
// lib/swarmp/actions; every change goes through runChange.

const find: Tool<OfficeCtx> = {
  description: "Find properties by address or postcode, and people by name: applicants, Teamline (the agency's own staff), partners such as contractors, tenants, and anyone else in the Directory, such as landlords and enquirers. Use first to turn a name into an id.",
  input: shape({ query: str("Words to search for", 80) }),
  run: async ({ query }, ctx) => {
    const q = String(query);
    // "Priya Shah" is a first and a last name.
    const [one, ...rest] = q.trim().split(/\s+/);
    const named = { OR: [{ firstName: { contains: q, mode: "insensitive" as const } }, { lastName: { contains: q, mode: "insensitive" as const } }, ...(rest.length ? [{ firstName: { contains: one, mode: "insensitive" as const }, lastName: { contains: rest.join(" "), mode: "insensitive" as const } }] : [])] };
    const [properties, applicants, team, partners, tenancies, others] = await Promise.all([
      prisma.property.findMany({ where: { agencyId: ctx.agencyId, OR: [{ address: { contains: q, mode: "insensitive" } }, { postcode: { contains: q, mode: "insensitive" } }] }, take: 8 }),
      prisma.applicant.findMany({ where: { agencyId: ctx.agencyId, ...named }, take: 8 }),
      prisma.user.findMany({ where: { agencyId: ctx.agencyId, deactivatedAt: null, ...named }, take: 8 }),
      prisma.partner.findMany({ where: { agencyId: ctx.agencyId, archivedAt: null, OR: [{ name: { contains: q, mode: "insensitive" } }, { contact: { contains: q, mode: "insensitive" } }, { trade: { contains: q, mode: "insensitive" } }] }, take: 8 }),
      prisma.tenancy.findMany({ where: { agencyId: ctx.agencyId, tenants: { contains: q, mode: "insensitive" } }, include: { property: { select: { address: true } } }, take: 8 }),
      directory(ctx.agencyId).then((all) => searchPeople(all, q).flatMap((p) => p.held.filter((h) => h.type === "landlord" || h.type === "contact")).slice(0, 8)),
    ]);
    return {
      properties: properties.map((p) => ({ propertyId: p.id, address: p.address, postcode: p.postcode, status: p.status, price: money(p.price, p.market) })),
      applicants: applicants.map((a) => ({ applicantId: a.id, person: `applicant:${a.id}`, name: `${a.firstName} ${a.lastName}`, wants: `${a.market === "SALE" ? "buy" : "rent"}, ${a.minBedrooms}+ beds, up to ${money(a.maxPrice, a.market)}` })),
      teamline: team.map((u) => ({ userId: u.id, person: `user:${u.id}`, name: `${u.firstName} ${u.lastName}`, hasMobile: !!u.mobile })),
      partners: partners.map((p) => ({ partnerId: p.id, person: `partner:${p.id}`, name: p.name, contact: p.contact, trade: p.trade, hasPhone: !!p.phone })),
      tenants: tenancies.map((t) => ({ tenancyId: t.id, person: `tenancy:${t.id}`, tenants: t.tenants, address: t.property.address })),
      directory: others.map((h) => ({ person: `${h.type}:${h.id}`, name: h.name, role: h.role, hasPhone: !!h.phone })),
    };
  },
};

const numbers: Tool<OfficeCtx> = {
  description: "Today's numbers: available properties, active applicants, viewings booked this week, viewings with no one booked, open repairs, enquiries and offers, and Swarmp Push activity.",
  input: shape({}),
  run: async (_i, ctx) => launchpadNumbers(ctx.agencyId),
};

export const READS: Record<string, Tool<OfficeCtx>> = { find, numbers, ...propertyReads, ...assetReads, ...peopleReads, ...viewingReads, ...calendarReads, ...receptionReads, ...maintenanceReads, ...legalReads, ...paymentReads, ...dispositionReads, ...docReads, ...fileReads, ...teamlineReads, ...walkthroughReads, ...appReads, ...skillReads };

export const CHANGES: Record<string, Change> = { ...viewingChanges, ...peopleChanges, ...propertyChanges, ...assetChanges, ...calendarChanges, ...receptionChanges, ...maintenanceChanges, ...legalChanges, ...paymentChanges, ...dispositionChanges, ...docChanges, ...fileChanges, ...teamlineChanges, ...teamChanges, ...appChanges, ...skillChanges };

/** The changes this person may make: admin ones only for admins, as on the pages. */
export const changesFor = (user: Pick<Actor, "role">) => Object.fromEntries(Object.entries(CHANGES).filter(([, c]) => !c.admin || user.role === "ADMIN"));

export async function launchpadNumbers(agencyId: string) {
  const now = new Date();
  const week = new Date(now.getTime() + 7 * 86_400_000);
  const [available, applicants, booked, open, running, invited, repairs, enquiries, offers] = await Promise.all([
    prisma.property.count({ where: { agencyId, status: "AVAILABLE" } }),
    prisma.applicant.count({ where: { agencyId, status: "ACTIVE" } }),
    prisma.viewing.count({ where: { agencyId, status: "BOOKED", startAt: { gte: now, lt: week } } }),
    prisma.viewing.count({ where: { agencyId, status: "OPEN", startAt: { gte: now, lt: week } } }),
    prisma.viewingCampaign.count({ where: { agencyId, status: "RUNNING" } }),
    prisma.viewingInvite.count({ where: { campaign: { agencyId }, createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } } }),
    prisma.repair.count({ where: { agencyId, status: "OPEN" } }),
    prisma.enquiry.count({ where: { agencyId, status: { not: "DONE" } } }),
    prisma.deal.count({ where: { agencyId, stage: { in: ["OFFERED", "ACCEPTED"] } } }),
  ]);
  return { availableProperties: available, activeApplicants: applicants, viewingsBookedThisWeek: booked, openSlotsThisWeek: open, swarmpPushFillingNow: running, invitationsSentThisWeek: invited, openRepairs: repairs, openEnquiries: enquiries, openOffers: offers };
}

/** Swarmp acting by itself, with nobody signed in. Whoever uses it decides which changes it may make. */
export const swarmpCtx = (agencyId: string): OfficeCtx => ({ agencyId, user: { id: null, email: ASSISTANT, agencyId, firstName: ASSISTANT, lastName: "", role: "SWARMP" } });

/** Makes one change, if this person may, and writes it in the audit trail. Never throws. */
export async function runChange(name: string, input: Record<string, unknown>, ctx: OfficeCtx): Promise<Outcome> {
  const change = Object.hasOwn(CHANGES, name) ? CHANGES[name] : undefined;
  if (!change) return refused("That can't be done here.");
  if (change.admin && ctx.user.role !== "ADMIN") return refused("Only an admin can do that.");
  const parsed = change.input.zod.safeParse(input);
  if (!parsed.success) return refused(parsed.error.issues[0]?.message ?? "Something's missing.");
  try {
    const by: OfficeCtx = ctx.user.id ? { ...ctx, user: { ...ctx.user, via: ASSISTANT } } : ctx;
    const summary = change.logged ? null : (change.brief ?? (await change.describe(parsed.data, by)));
    const outcome = await change.run(parsed.data, by);
    if (outcome.ok && !change.logged) await recordAudit(by.user, { action: `office.${name}`, summary: `${summary ?? name}: ${outcome.message}`, targetId: outcome.id });
    return outcome;
  } catch (error) {
    console.error(JSON.stringify({ event: "swarmp_change_failed", change: name, error: String(error) }));
    return refused("That didn't work. Nothing may have changed, so check before trying again.");
  }
}

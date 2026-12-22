import type { Tool } from "@/lib/ai";
import { day } from "@/lib/compliance-store";
import { prisma } from "@/lib/db";
import { displayPhone } from "@/lib/integrations/phone";
import { STAGES, stageOf, targetStatus, URGENCIES } from "@/lib/maintenance/rules";
import { addRepairNote, arrangeRepair, closeRepair, reopenRepair, saveRepair } from "@/lib/maintenance/store";
import { poundsLabel } from "@/lib/pounds";
import { date, id, oneOf, optional, shape, str } from "@/lib/schema";
import { londonDay, TZ } from "@/lib/time";

import { asValues, details, dayWords, done, from, refused, type Change, type OfficeCtx } from "../action";
import { addressOf, at, memberName, partnerName } from "./common";

const urgencies = Object.keys(URGENCIES) as [string, ...string[]];
const line = async (agencyId: string, repairId: unknown) => {
  const r = await prisma.repair.findFirst({ where: { id: String(repairId), agencyId }, include: { property: { select: { address: true } } } });
  return r && `"${r.title}" at ${r.property.address}`;
};
const href = (x: string) => `/maintenance/${x}`;
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const visit = { partnerId: optional(id("The contractor's partner id")), assigneeId: optional(id("Who in Teamline looks after it: their user id")), date: optional(date("The day of the visit")), time: optional(str("The time of the visit, HH:MM", 5)) };

/** " , given to X, looked after by Y, visiting Z", or null if someone named isn't there. */
async function plan(i: Record<string, unknown>, agencyId: string): Promise<string | null> {
  const [partner, member] = await Promise.all([partnerName(agencyId, i.partnerId), memberName(agencyId, i.assigneeId)]);
  if ((i.partnerId && !partner) || (i.assigneeId && !member)) return null;
  return [partner && `given to ${partner}`, member && `looked after by ${member}`, i.date && `visit on ${dayWords(i.date)}${i.time ? ` at ${i.time}` : ""}`].filter(Boolean).join(", ");
}

export const maintenanceReads: Record<string, Tool<OfficeCtx>> = {
  repairs: {
    description: "Repairs in Maintenance: open ones by default, with their stage, target and who has them.",
    input: shape({ status: optional(oneOf(["OPEN", "DONE", "CANCELLED"] as const, "Default OPEN")), propertyId: optional(id("Only at this property")) }),
    run: async ({ status, propertyId }, ctx) => {
      const rows = await prisma.repair.findMany({ where: { agencyId: ctx.agencyId, status: String(status ?? "OPEN"), ...(propertyId ? { propertyId: String(propertyId) } : {}) }, include: { property: { select: { address: true } }, partner: { select: { name: true } }, assignee: { select: { firstName: true } } }, orderBy: { createdAt: "desc" }, take: 50 });
      return rows.map((r) => ({ repairId: r.id, title: r.title, address: r.property.address, urgency: r.urgency, stage: STAGES[stageOf(r)], target: targetStatus(r).label, contractor: r.partner?.name, lookedAfterBy: r.assignee?.firstName, visit: at(r.visitAt) }));
    },
  },
  repair: {
    description: "One repair in full, with its history.",
    input: shape({ repairId: id("Repair id") }),
    run: async ({ repairId }, ctx) => {
      const r = await prisma.repair.findFirst({ where: { id: String(repairId), agencyId: ctx.agencyId }, include: { property: { select: { id: true, address: true } }, partner: true, assignee: { select: { id: true, firstName: true, lastName: true } }, asset: true, notes: { orderBy: { createdAt: "asc" } } } });
      if (!r) return { error: "Not found" };
      return { title: r.title, details: r.details, asset: r.asset && { assetId: r.asset.id, name: r.asset.name, make: r.asset.brand, model: r.asset.model, serial: r.asset.serial, guaranteeEnds: day(r.asset.warrantyUntil) }, propertyId: r.property.id, address: r.property.address, urgency: r.urgency, stage: STAGES[stageOf(r)], reportedBy: r.reporterName, reporterPhone: r.reporterPhone && displayPhone(r.reporterPhone), reporterEmail: r.reporterEmail, contractor: r.partner && { partnerId: r.partner.id, name: r.partner.name }, lookedAfterBy: r.assignee && `${r.assignee.firstName} ${r.assignee.lastName}`, visit: at(r.visitAt), cost: r.costPence === null ? null : poundsLabel(r.costPence), history: r.notes.map((n) => `${at(n.createdAt)}, ${n.byName}: ${n.body}`) };
    },
  },
};

export const maintenanceChanges: Record<string, Change> = {
  log_repair: {
    description: "Log something to fix at a property, optionally with who does it and when they visit. EMERGENCY is danger, no heating or hot water, or a serious leak. Give enquiryId when it came from Reception.",
    input: shape({ propertyId: id("Property id"), title: str("What's wrong, in a few words", 120), urgency: oneOf(urgencies, "How urgent"), details: optional(str("More about it", 4000)), assetId: optional(id("The thing that needs fixing, from assets")), reporterName: optional(str("Who reported it", 120)), reporterPhone: optional(str("Their phone number", 30)), reporterEmail: optional(str("Their email", 120)), ...visit, enquiryId: optional(id("The enquiry it came from")) }),
    logged: true,
    describe: async (i, ctx) => {
      const [address, who] = await Promise.all([addressOf(ctx.agencyId, i.propertyId), plan(i, ctx.agencyId)]);
      return address && who !== null ? `log a repair at ${address}: "${i.title}" (${[details(i, ["title", "date", "time"]), who].filter(Boolean).join("; ")})` : null;
    },
    run: async (i, ctx) => {
      const v = asValues(i);
      const r = await saveRepair(ctx.user, v);
      if (!r.ok) return refused(r.error);
      if (v.partnerId || v.assigneeId || v.date) {
        const arranged = await arrangeRepair(ctx.user, r.id, v);
        if (!arranged.ok) return done(`Logged, but not arranged: ${arranged.error}`, r.id, href(r.id));
      }
      return done("Logged in Maintenance.", r.id, href(r.id));
    },
  },
  arrange_repair: {
    description: "Give a repair to a contractor or someone in Teamline, or set when they visit. Give only what changes.",
    input: shape({ repairId: id("Repair id"), ...visit }),
    logged: true,
    describe: async (i, ctx) => {
      const [what, who] = await Promise.all([line(ctx.agencyId, i.repairId), plan(i, ctx.agencyId)]);
      return what && who ? `arrange ${what}: ${who}` : null;
    },
    run: async (i, ctx) => {
      const r = await prisma.repair.findFirst({ where: { id: String(i.repairId), agencyId: ctx.agencyId } });
      if (!r) return refused("That repair isn't there any more.");
      const now = { partnerId: r.partnerId ?? "", assigneeId: r.assigneeId ?? "", date: r.visitAt ? londonDay(r.visitAt) : "", time: r.visitAt ? hm.format(r.visitAt) : "" };
      return from(await arrangeRepair(ctx.user, r.id, { ...now, ...asValues(i) }), "Arranged.", href);
    },
  },
  add_repair_note: {
    description: "Add a note to a repair's history.",
    input: shape({ repairId: id("Repair id"), note: str("The note", 2000) }),
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.repairId);
      return what && `add a note to ${what}: "${i.note}"`;
    },
    run: async (i, ctx) => from(await addRepairNote(ctx.user, String(i.repairId), String(i.note)), "Added.", href),
  },
  close_repair: {
    description: "Close a repair: fixed (with what it cost, if known), or not needed (with why).",
    input: shape({ repairId: id("Repair id"), outcome: oneOf(["DONE", "CANCELLED"] as const, "Fixed (DONE) or not needed (CANCELLED)"), cost: optional(str("What it cost, e.g. 85.50", 12)), note: optional(str("What was done, or why it isn't needed", 1000)) }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.repairId);
      return what && `mark ${what} as ${i.outcome === "DONE" ? "fixed" : "not needed"}${i.cost ? `, cost £${i.cost}` : ""}${i.note ? `: "${i.note}"` : ""}`;
    },
    run: async (i, ctx) => from(await closeRepair(ctx.user, String(i.repairId), { ...asValues(i), body: String(i.note ?? "") }), "Closed.", href),
  },
  reopen_repair: {
    description: "Open a closed repair again.",
    input: shape({ repairId: id("Repair id") }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.repairId);
      return what && `open ${what} again`;
    },
    run: async (i, ctx) => from(await reopenRepair(ctx.user, String(i.repairId)), "Open again.", href),
  },
};

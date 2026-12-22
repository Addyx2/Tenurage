import type { Tool } from "@/lib/ai";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { landlordRent } from "@/lib/payments/landlords";
import { pauseMessages, resumeMessages, sendRentMessage } from "@/lib/payments/messages";
import { bankCheckedTo, rentRows, settingsOf } from "@/lib/payments/store";
import { poundsLabel } from "@/lib/pounds";
import { bool, date, id, optional, shape, str } from "@/lib/schema";
import { londonDay } from "@/lib/time";

import { dayWords, done, refused, type Change, type OfficeCtx } from "../action";

// Payments: who has paid their rent, and the texts about it. Rent texts only
// go through sendRentMessage, which checks for pauses, payments that might be
// theirs, and the hours.

const href = (tenancyId: unknown) => `/payments/${tenancyId}`;
const line = async (agencyId: string, tenancyId: unknown) => {
  const t = await prisma.tenancy.findFirst({ where: { id: String(tenancyId), agencyId }, include: { property: { select: { address: true } } } });
  return t && `${t.tenants}'s tenancy at ${t.property.address}`;
};
const waiting = (agencyId: string, messageId: unknown) => prisma.rentMessage.findFirst({ where: { id: String(messageId), agencyId, status: "READY" } });

export const paymentReads: Record<string, Tool<OfficeCtx>> = {
  rent: {
    description: "Rent in Payments: what each tenancy owes, whether it's late, and any text about it waiting to be sent. Rent is only late once the bank has been read past the day it was due.",
    input: shape({ owing: optional(bool("Only tenancies that owe something")), tenancyId: optional(id("Only this tenancy")) }),
    run: async ({ owing, tenancyId }, ctx) => {
      if (!(await settingsOf(ctx.agencyId))) return { error: "Payments isn't switched on yet. An admin can start it on the Payments page." };
      const [all, checkedTo] = await Promise.all([rentRows(ctx.agencyId), bankCheckedTo(ctx.agencyId)]);
      const rows = all.filter((r) => (!owing || r.ledger.owedPence > 0) && (!tenancyId || r.tenancy.id === tenancyId));
      return {
        bankReadTo: checkedTo,
        total: rows.length,
        tenancies: rows.slice(0, 60).map((r) => ({
          tenancyId: r.tenancy.id, tenants: r.tenancy.tenants, address: r.tenancy.property.address, state: r.status.state, status: r.status.label, owed: poundsLabel(r.ledger.owedPence), textsPaused: r.paused,
          lastPaid: r.tenancy.payments[0] && `${poundsLabel(r.tenancy.payments[0].amountPence)} on ${dayWords(r.tenancy.payments[0].receivedOn.toISOString().slice(0, 10))}`,
          textsWaiting: r.tenancy.messages.filter((m) => m.status === "READY").map((m) => ({ messageId: m.id, to: m.name, text: m.body })),
        })),
      };
    },
  },
  landlord_rent: {
    description: "What came in for each landlord in a month, less the agency's percentage fee. Fixed fees, repairs and tax aren't taken off.",
    input: shape({ month: optional(date("Any day in the month. This month by default")) }),
    run: async ({ month }, ctx) => {
      const { landlords, unowned } = await landlordRent(ctx.agencyId, String(month ?? londonDay()).slice(0, 7));
      return { landlords: landlords.slice(0, 60).map((l) => ({ landlordId: l.id, name: l.name, theirs: poundsLabel(l.theirsPence), checkTaxFirst: l.withholdTax, properties: l.properties.map((p) => ({ address: p.address, sharePercent: p.shareBp / 100, due: poundsLabel(p.duePence), cameIn: poundsLabel(p.inPence), fee: p.feeBp === null ? "not recorded" : poundsLabel(p.feePence), theirs: poundsLabel(p.theirsPence) })) })), noOwnerRecorded: unowned.map((p) => p.address) };
    },
  },
};

export const paymentChanges: Record<string, Change> = {
  send_rent_text: {
    description: "Send a text about rent that's waiting in Payments. Always use this for late rent, never an ordinary text. Give the waiting text as it is, or as the office asked for it to be changed.",
    input: shape({ messageId: id("The waiting text's messageId, from rent"), text: str("The whole text to send", 500) }),
    logged: true,
    describe: async (i, ctx) => {
      const m = await waiting(ctx.agencyId, i.messageId);
      return m && `text ${m.name} about rent: "${i.text}"`;
    },
    run: async (i, ctx) => {
      const { id: userId, firstName, lastName } = ctx.user;
      if (!userId) return refused("Someone in the office has to approve that.");
      const m = await waiting(ctx.agencyId, i.messageId);
      if (!m) return refused("That message isn't waiting any more.");
      const r = await sendRentMessage(ctx.agencyId, m.id, { id: userId, firstName, lastName }, String(i.text));
      if (!r.ok) return refused(r.reason);
      await recordAudit(ctx.user, { action: "payments.message", summary: `Texted ${m.name} about rent`, targetType: "tenancy", targetId: m.tenancyId });
      return done(`Sent to ${m.name}.`, m.tenancyId, href(m.tenancyId));
    },
  },
  pause_rent_texts: {
    description: "Stop texts about a tenancy's late rent, such as for Breathing Space or an agreed plan, until a day or until someone starts them again.",
    input: shape({ tenancyId: id("Tenancy id"), reason: str("Why", 200), until: optional(date("The last day they're paused")) }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.tenancyId);
      return what && `pause rent texts for ${what}${i.until ? ` until ${dayWords(i.until)}` : ""}: "${i.reason}"`;
    },
    run: async (i, ctx) => {
      if (i.until && String(i.until) < londonDay()) return refused("The last day has to be today or later.");
      if (!(await pauseMessages(ctx.agencyId, String(i.tenancyId), String(i.reason), i.until ? String(i.until) : null, `${ctx.user.firstName} ${ctx.user.lastName}`.trim()))) return refused("That tenancy isn't there any more.");
      await recordAudit(ctx.user, { action: "payments.pause", summary: "Paused late-rent messages", targetType: "tenancy", targetId: String(i.tenancyId) });
      return done("Paused.", String(i.tenancyId), href(i.tenancyId));
    },
  },
  resume_rent_texts: {
    description: "Let texts about a tenancy's late rent go again after a pause.",
    input: shape({ tenancyId: id("Tenancy id") }),
    logged: true,
    describe: async (i, ctx) => {
      const what = await line(ctx.agencyId, i.tenancyId);
      return what && `start rent texts again for ${what}`;
    },
    run: async (i, ctx) => {
      if (!(await resumeMessages(ctx.agencyId, String(i.tenancyId)))) return refused("They aren't paused.");
      await recordAudit(ctx.user, { action: "payments.resume", summary: "Started late-rent messages again", targetType: "tenancy", targetId: String(i.tenancyId) });
      return done("Texts can go again.", String(i.tenancyId), href(i.tenancyId));
    },
  },
};

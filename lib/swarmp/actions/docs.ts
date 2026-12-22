import type { Tool } from "@/lib/ai";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { draftDocument } from "@/lib/docs";
import { id, oneOf, optional, shape, str } from "@/lib/schema";

import { done, refused, type Change, type OfficeCtx } from "../action";
import { at } from "./common";

export const docReads: Record<string, Tool<OfficeCtx>> = {
  documents: {
    description: "Documents written in Docs, latest first, optionally with words from the title.",
    input: shape({ query: optional(str("Words in the title", 80)) }),
    run: async ({ query }, ctx) => (await prisma.document.findMany({ where: { agencyId: ctx.agencyId, ...(query ? { title: { contains: String(query), mode: "insensitive" } } : {}) }, orderBy: { updatedAt: "desc" }, take: 25, select: { id: true, title: true, kind: true, status: true, updatedAt: true } })).map((d) => ({ documentId: d.id, title: d.title, kind: d.kind, status: d.status, changed: at(d.updatedAt), page: `/docs/${d.id}` })),
  },
  document: {
    description: "The full text of one document in Docs.",
    input: shape({ documentId: id("Document id") }),
    run: async ({ documentId }, ctx) => {
      const d = await prisma.document.findFirst({ where: { id: String(documentId), agencyId: ctx.agencyId } });
      return d ? { title: d.title, kind: d.kind, status: d.status, body: d.body } : { error: "Not found" };
    },
  },
};

/** Drafting is safe (it only makes a draft), so Swarmp and Swarmp Push do it at once. */
export const DRAFT_TOOL: Tool<OfficeCtx> = {
  description: "Draft a document: property particulars, a viewing confirmation, or a short letter or email. It's saved as a draft in Docs for someone to check.",
  input: shape({ kind: oneOf(["particulars", "viewing_confirmation", "letter"] as const, "What to draft"), propertyId: optional(id("Property id, if it's about one")), brief: optional(str("For a letter: what it should say", 600)) }),
  run: async (i, ctx) => {
    const r = await draftDocument(ctx.agencyId, ctx.user.id, { kind: i.kind as "particulars" | "viewing_confirmation" | "letter", propertyId: i.propertyId as string | undefined, brief: i.brief as string | undefined });
    if (!r.ok) return { error: r.error };
    await recordAudit(ctx.user, { action: "docs.draft", summary: `Drafted ${r.title}`, targetType: "document", targetId: r.id });
    return { drafted: r.title, page: `/docs/${r.id}` };
  },
};

/** For anything longer that Swarmp writes itself, in the chat. */
export const WRITE_TOOL: Tool<OfficeCtx> = {
  description: "Save something you've written, such as a report, summary, checklist or longer letter, as a draft in Docs. Plain text, no markdown. Never a tenancy agreement, legal notice or contract.",
  input: shape({ title: str("Its title", 200), body: str("The whole text", 20_000), propertyId: optional(id("Property id, if it's about one")) }),
  run: async (i, ctx) => {
    if (i.propertyId && !(await prisma.property.count({ where: { id: String(i.propertyId), agencyId: ctx.agencyId } }))) return { error: "That property wasn't found." };
    const d = await prisma.document.create({ data: { agencyId: ctx.agencyId, propertyId: (i.propertyId as string | undefined) ?? null, kind: "letter", title: String(i.title), body: String(i.body), madeBy: "ai", createdById: ctx.user.id } });
    await recordAudit(ctx.user, { action: "docs.draft", summary: `Drafted ${d.title}`, targetType: "document", targetId: d.id });
    return { saved: d.title, page: `/docs/${d.id}` };
  },
};

export const docChanges: Record<string, Change> = {
  update_document: {
    description: "Replace the text of a document in Docs, or mark it final. Read it first and give the whole new text.",
    input: shape({ documentId: id("Document id"), title: optional(str("New title", 200)), body: optional(str("The whole new text", 20_000)), status: optional(oneOf(["DRAFT", "FINAL"] as const, "Draft or final")) }),
    brief: "Changed a document",
    describe: async (i, ctx) => {
      const d = await prisma.document.findFirst({ where: { id: String(i.documentId), agencyId: ctx.agencyId }, select: { title: true } });
      const what = [i.title && `the title to "${i.title}"`, i.body && `the text to:\n\n${i.body}`, i.status && `it to ${String(i.status).toLowerCase()}`].filter(Boolean);
      return d && what.length ? `change ${d.title}: ${what.join("; ")}` : null;
    },
    run: async (i, ctx) => {
      const r = await prisma.document.updateMany({ where: { id: String(i.documentId), agencyId: ctx.agencyId }, data: { title: i.title as string | undefined, body: i.body as string | undefined, status: i.status as string | undefined } });
      return r.count ? done("Changed.", String(i.documentId), `/docs/${i.documentId}`) : refused("That document isn't there any more.");
    },
  },
};

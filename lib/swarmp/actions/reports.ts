import type { Tool } from "@/lib/ai";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { readFile, saveFile } from "@/lib/files/store";
import { reportPdf, type ReportSection, type ReportTable } from "@/lib/reports/pdf";
import { bool, id, list, optional, shape, str } from "@/lib/schema";

import type { OfficeCtx } from "../action";
import { addressOf } from "./common";

const MOST_PHOTOS = 60;
/** mydeposits takes files up to 20 MB, and DPS emails up to 20 MB. */
const MOST_BYTES = 18 * 1024 * 1024;
const stamp = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Where each photo came from and when, from Tenurage's own records rather than from whoever writes the report. */
async function notes(agencyId: string, ids: string[]): Promise<Map<string, string>> {
  const [files, taken] = await Promise.all([
    prisma.file.findMany({ where: { agencyId, id: { in: ids } }, select: { id: true, name: true, createdAt: true } }),
    prisma.walkthroughPhoto.findMany({ where: { fileId: { in: ids }, room: { walkthrough: { agencyId } } }, select: { fileId: true, receivedAt: true, room: { select: { walkthrough: { select: { byName: true } } } } } }),
  ]);
  return new Map(files.map((f) => {
    const t = taken.find((x) => x.fileId === f.id);
    return [f.id, t ? `Taken with the live camera in Tenurage by ${t.room.walkthrough.byName}, received ${stamp.format(t.receivedAt)}` : `${f.name}, added to Tenurage ${stamp.format(f.createdAt)}`];
  }));
}

/** Safe to do at once: it only adds a file to Docs. */
export const REPORT_TOOL: Tool<OfficeCtx> = {
  description: "Make a report as a PDF, saved in Docs: headed sections with text, tables and photos from Docs or a walkthrough. For anything going outside the agency that needs photos or tables, such as a deposit scheme report. Photos show two across, so put a before and after next to each other. Each photo's date is added for you. Never a tenancy agreement, legal notice or contract.",
  input: shape({
    title: str("Its title", 120),
    about: optional(str("A line under the title: the address, the people, the dates", 300)),
    propertyId: optional(id("Property id, if it's about one")),
    sections: list(
      shape({
        heading: str("Heading", 120),
        text: optional(str("Plain text. Start a line with '- ' for a list", 8000)),
        table: optional(shape({ columns: list(str("A heading", 60), "Column headings", 6), rows: list(list(str("A cell. Use '-' if there's nothing to put", 400), "One row, a cell for each column", 6), "Rows, without a total", 80), total: optional(bool("Add a row with each column of £ amounts added up")) })),
        photos: optional(list(shape({ fileId: id("The photo's file id"), caption: str("The room, the item and what it shows, and whether it's the start or the end", 200) }), "Photos", MOST_PHOTOS)),
      }),
      "The report, in order",
      40,
    ),
  }),
  run: async (i, ctx) => {
    const sections = i.sections as (Omit<ReportSection, "photos"> & { table?: ReportTable; photos?: { fileId: string; caption: string }[] })[];
    if (i.propertyId && !(await addressOf(ctx.agencyId, i.propertyId))) return { error: "That property wasn't found." };
    const wanted = [...new Set(sections.flatMap((s) => s.photos?.map((p) => p.fileId) ?? []))];
    if (wanted.length > MOST_PHOTOS) return { error: `A report can have ${MOST_PHOTOS} photos. Keep the ones that show something.` };
    const [agency, about] = await Promise.all([prisma.agency.findUniqueOrThrow({ where: { id: ctx.agencyId }, select: { name: true } }), notes(ctx.agencyId, wanted)]);
    const photos = new Map<string, Uint8Array>();
    for (let at = 0; at < wanted.length; at += 6) {
      const got = await Promise.all(wanted.slice(at, at + 6).map((f) => readFile(ctx.agencyId, f).catch(() => null)));
      for (const g of got) if (g?.file.kind === "photo") photos.set(g.file.id, g.bytes);
    }
    // A report with a hole where the evidence should be is worse than none.
    const missing = wanted.filter((f) => !photos.has(f));
    if (missing.length) return { error: `These aren't photos that can be opened: ${missing.join(", ")}. Check the ids, or leave them out.` };
    const bytes = await reportPdf({
      title: String(i.title),
      about: i.about as string | undefined,
      agency: agency.name,
      made: stamp.format(new Date()),
      sections: sections.map((s) => ({ ...s, photos: s.photos?.map((p) => ({ bytes: photos.get(p.fileId)!, caption: p.caption, note: about.get(p.fileId) ?? "" })) })),
    });
    if (bytes.byteLength > MOST_BYTES) return { error: "It came out over 18 MB, which is more than a deposit scheme or an inbox may take. Use fewer photos, or split it in two." };
    const r = await saveFile(ctx.agencyId, { name: `${String(i.title).replace(/\s*:\s*/g, " - ").replace(/[/\\]+/g, "-")}.pdf`, bytes, userId: null, source: "swarmp", propertyId: i.propertyId as string | undefined });
    if (!r.ok) return { error: r.error };
    await recordAudit(ctx.user, { action: "docs.report", summary: `Made the report ${r.file.name}`, targetType: "file", targetId: r.file.id });
    return { saved: r.file.name, fileId: r.file.id, page: r.file.href };
  },
};

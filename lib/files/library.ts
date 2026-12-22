import { prisma } from "@/lib/db";

import { fileRows } from "./store";
import { FILE_KINDS, fileSrc, idFromSrc, KIND_LABEL, sizeLabel, type FileKind } from "./types";

// Everything Docs shows, in one list: documents written in Tenurage, files,
// and tour videos that are links to somewhere else.

export const SHOW = [
  { slug: "written", label: "Written documents" },
  { slug: "photo", label: "Photos" },
  { slug: "video", label: "Videos" },
  { slug: "pdf", label: "PDFs" },
  { slug: "document", label: "Other files" },
] as const;
export type Show = (typeof SHOW)[number]["slug"];
export const isShow = (s: string | undefined): s is Show => SHOW.some((x) => x.slug === s);

export const DOC_LABEL: Record<string, string> = { particulars: "Particulars", viewing_confirmation: "Viewing confirmation", letter: "Letter" };

export interface LibraryItem {
  key: string;
  href: string;
  title: string;
  kind: "written" | FileKind;
  /** What it is, in a few words. */
  about: string;
  property: string | null;
  at: Date;
  /** A photo to show as its picture. */
  photo?: string;
  draft?: boolean;
}

/** Newest first. `more` when there are others after these. */
export async function library(agencyId: string, { query = "", show, propertyId, take = 48 }: { query?: string; show?: Show; propertyId?: string; take?: number }): Promise<{ items: LibraryItem[]; more: boolean }> {
  const q = query.trim();
  const has = { contains: q, mode: "insensitive" as const };
  const kind = FILE_KINDS.find((k) => k === show);
  const [docs, files, tours] = await Promise.all([
    !show || show === "written"
      ? prisma.document.findMany({ where: { agencyId, propertyId, ...(q ? { OR: [{ title: has }, { body: has }, { property: { address: has } }] } : {}) }, select: { id: true, title: true, kind: true, status: true, madeBy: true, updatedAt: true, property: { select: { address: true } } }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: take + 1 })
      : [],
    show === "written" ? [] : fileRows(agencyId, { query: q, kind, propertyId, take: take + 1 }),
    !show || show === "video"
      ? prisma.property.findMany({ where: { agencyId, id: propertyId, videoUrl: { startsWith: "https://" }, ...(q ? { address: has } : {}) }, select: { id: true, address: true, updatedAt: true }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: take + 1 })
      : [],
  ]);
  const items: LibraryItem[] = [
    ...docs.map((d) => ({ key: d.id, href: `/docs/${d.id}`, title: d.title, kind: "written" as const, about: `${DOC_LABEL[d.kind] ?? "Document"}${d.madeBy === "ai" ? ", written with AI" : ""}`, property: d.property?.address ?? null, at: d.updatedAt, draft: d.status !== "FINAL" })),
    ...files.map((f) => ({ key: f.id, href: `/docs/files/${f.id}`, title: f.name, kind: f.kind as FileKind, about: `${KIND_LABEL[f.kind as FileKind]}, ${sizeLabel(f.size)}${f.source === "swarmp" && !f.createdById ? ", made by Swarmp" : ""}`, property: f.property?.address ?? null, at: f.createdAt, photo: f.kind === "photo" ? fileSrc(f.id) : undefined })),
    ...tours.map((p) => ({ key: `tour-${p.id}`, href: `/properties/${p.id}#media`, title: `Video tour of ${p.address.split(",")[0]}`, kind: "video" as const, about: "Video, kept outside Tenurage", property: p.address, at: p.updatedAt })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  return { items: items.slice(0, take), more: items.length > take };
}

/** Whether a property already shows this file. */
export const onProperty = (p: { photos: string[]; videoUrl: string | null }, id: string) => p.photos.some((s) => idFromSrc(s) === id) || idFromSrc(p.videoUrl ?? "") === id;

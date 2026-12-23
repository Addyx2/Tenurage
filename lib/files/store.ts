import { randomUUID } from "node:crypto";

import { del, get, head, issueSignedToken, presignUrl, put, type IssuedSignedToken } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import type { File as FileRow, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { storageLimit, UNPAID } from "@/lib/plans/usage";

import { diskDelete, diskRead, diskResponse, diskRoot, diskSize, diskWrite } from "./disk";
import { checkFile, fileHref, fileSrc, FILE_SOURCES, MAX_BYTES, type FileInfo, type FileKind, type FileSource } from "./types";

// Every file in Tenurage, from any feature, is saved here and shows in Docs.
// The File table says what there is; the bytes are in a private Vercel Blob
// store (or on disk in development). Nothing in the store can be opened
// without a link signed here, after checking the file is the agency's own.

const GB = 1024 ** 3;
/**
 * All agencies together. Vercel's free plan includes 1 GB, and going over
 * locks every file for 30 days, so stop short of it. On a paid plan, set
 * FILES_LIMIT_GB.
 */
const totalLimit = () => (Number(process.env.FILES_LIMIT_GB) || 0.9) * GB;
/** How long a browser has to send a file, and when one that never arrived is cleared away. */
export const UPLOAD_MS = 6 * 3_600_000;

export type Saved = { ok: true; file: FileInfo } | { ok: false; error: string };

const blobReady = () => !!process.env.BLOB_READ_WRITE_TOKEN;
/** Where files go, or null if storage isn't set up. */
const place = (): "blob" | "disk" | null => (blobReady() ? "blob" : diskRoot() ? "disk" : null);
export const filesReady = () => place() !== null;
const NOT_READY = "File storage isn't set up yet, so files can't be saved.";

const info = (f: FileRow): FileInfo => ({ id: f.id, name: f.name, type: f.type, size: f.size, kind: f.kind as FileKind, source: f.source as FileSource, propertyId: f.propertyId, createdAt: f.createdAt.toISOString(), href: fileHref(f.id) });

interface NewFile {
  name: string;
  type?: string;
  size: number;
  /** Null for Swarmp itself. */
  userId: string | null;
  source: FileSource;
  propertyId?: string | null;
}

/** Checks a new file and holds its place, before any of it is saved. */
async function reserve(agencyId: string, input: NewFile): Promise<{ row: FileRow } | { error: string }> {
  if (!place()) return { error: NOT_READY };
  const checked = checkFile(input);
  if ("error" in checked) return checked;
  if (!FILE_SOURCES.includes(input.source)) return { error: "That file couldn't be saved." };
  if (input.propertyId && !(await prisma.property.findFirst({ where: { id: input.propertyId, agencyId }, select: { id: true } }))) return { error: "That property wasn't found." };
  await clearAbandoned(agencyId);
  const [limit, own, all] = await Promise.all([
    storageLimit(agencyId),
    prisma.file.aggregate({ where: { agencyId }, _sum: { size: true } }),
    prisma.file.aggregate({ _sum: { size: true } }),
  ]);
  if (!limit) return { error: UNPAID };
  if (Number(own._sum.size ?? 0) + input.size > limit) return { error: `Your ${limit / GB} GB of file storage is full. Delete files you don't need from Docs, or an admin can see plans with more in Accounts.` };
  if (Number(all._sum.size ?? 0) + input.size > totalLimit()) return { error: "Tenurage's file storage is full, so this file wasn't saved." };
  const id = randomUUID().replaceAll("-", "");
  const ext = checked.name.slice(checked.name.lastIndexOf(".")).toLowerCase();
  const plain = checked.name.slice(0, -ext.length).normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "file";
  const row = await prisma.file.create({ data: { id, agencyId, ...checked, size: input.size, path: `${agencyId}/${id}/${plain}${ext}`, source: input.source, propertyId: input.propertyId || null, createdById: input.userId } });
  return { row };
}

/** Saves a file the server already has. */
export async function saveFile(agencyId: string, input: Omit<NewFile, "size"> & { bytes: Uint8Array }): Promise<Saved> {
  const held = await reserve(agencyId, { ...input, size: input.bytes.byteLength });
  if ("error" in held) return { ok: false, error: held.error };
  const { row } = held;
  try {
    if (place() === "disk") await diskWrite(row.path, input.bytes);
    else await put(row.path, Buffer.from(input.bytes), { access: "private", contentType: row.type });
  } catch (error) {
    console.error("files: couldn't save", row.id, error);
    await prisma.file.deleteMany({ where: { id: row.id } });
    return { ok: false, error: "The file couldn't be saved just now. Try again." };
  }
  return { ok: true, file: info(await prisma.file.update({ where: { id: row.id }, data: { status: "READY" } })) };
}

/** First step of an upload from the browser: see lib/files/upload.ts. */
export async function startUpload(agencyId: string, input: NewFile) {
  const held = await reserve(agencyId, input);
  if ("error" in held) return { ok: false as const, error: held.error };
  const { id, path, type, size, createdAt } = held.row;
  // Lets the browser send this one file, of the type and size it said, and nothing else. None in development.
  const token = place() === "blob" ? await generateClientTokenFromReadWriteToken({ pathname: path, allowedContentTypes: [type], maximumSizeInBytes: size, validUntil: createdAt.getTime() + UPLOAD_MS, addRandomSuffix: false, allowOverwrite: false }) : null;
  return { ok: true as const, id, path, type, token };
}

/** The upload someone started and hasn't finished. */
const uploading = (user: { id: string; agencyId: string }, where: Prisma.FileWhereInput) => prisma.file.findFirst({ where: { ...where, agencyId: user.agencyId, createdById: user.id, status: "UPLOADING" } });

/** In development the browser sends it here instead. */
export async function receiveUpload(user: { id: string; agencyId: string }, id: string, bytes: Uint8Array): Promise<boolean> {
  const row = place() === "disk" ? await uploading(user, { id }) : null;
  if (!row || bytes.byteLength > row.size) return false;
  await diskWrite(row.path, bytes);
  return true;
}

/** Last step: checks it all arrived, and shows it in Docs. */
export async function finishUpload(user: { id: string; agencyId: string }, id: string): Promise<Saved> {
  const row = await uploading(user, { id });
  const size = row ? await storedSize(row.path) : null;
  if (!row || size !== row.size) return { ok: false, error: "The file didn't all arrive. Try again." };
  return { ok: true, file: info(await prisma.file.update({ where: { id }, data: { status: "READY" } })) };
}

export async function cancelUpload(user: { id: string; agencyId: string }, id: string): Promise<void> {
  const row = await uploading(user, { id });
  if (row) await erase(row);
}

const storedSize = (path: string) => (place() === "disk" ? diskSize(path) : head(path, { abortSignal: AbortSignal.timeout(20_000) }).then((b) => b.size, () => null));

async function erase(row: Pick<FileRow, "id" | "path">): Promise<void> {
  if (place() === "disk") await diskDelete(row.path);
  else await del(row.path);
  await prisma.file.deleteMany({ where: { id: row.id } });
}

async function clearAbandoned(agencyId: string): Promise<void> {
  const rows = await prisma.file.findMany({ where: { agencyId, status: "UPLOADING", createdAt: { lt: new Date(Date.now() - 2 * UPLOAD_MS) } }, take: 20 });
  for (const row of rows) await erase(row).catch((error) => console.error("files: couldn't clear", row.id, error));
}

const ready = (agencyId: string, id: string) => prisma.file.findFirst({ where: { id, agencyId, status: "READY" } });

export async function fileInfo(agencyId: string, id: string): Promise<FileInfo | null> {
  const row = await ready(agencyId, id);
  return row && info(row);
}

/** A file and its bytes, or null if it isn't there. Not for videos, which are too big to hold: `fileUrl` those. */
export async function readFile(agencyId: string, id: string): Promise<{ file: FileInfo; bytes: Uint8Array } | null> {
  const row = await ready(agencyId, id);
  if (!row || !place() || row.size > MAX_BYTES.document) return null;
  if (place() === "disk") {
    const bytes = await diskRead(row.path);
    return bytes && { file: info(row), bytes };
  }
  const found = await get(row.path, { access: "private" });
  if (found?.statusCode !== 200) return null;
  return { file: info(row), bytes: new Uint8Array(await new Response(found.stream).arrayBuffer()) };
}

/** Newest first. `query` looks in the name and the property's address. Walkthroughs have dozens of photos each, so theirs only come when asked for. */
export async function findFiles(agencyId: string, by: { query?: string; kind?: FileKind; propertyId?: string; source?: FileSource; take?: number } = {}): Promise<FileInfo[]> {
  return (await fileRows(agencyId, by)).map(info);
}

export function fileRows(agencyId: string, { query, kind, propertyId, source, take = 20 }: Parameters<typeof findFiles>[1] = {}) {
  const has = { contains: query?.trim(), mode: "insensitive" as const };
  return prisma.file.findMany({
    where: { agencyId, status: "READY", kind, propertyId, source: source ?? { not: "walkthrough" }, ...(query?.trim() ? { OR: [{ name: has }, { property: { address: has } }] } : {}) },
    include: { property: { select: { address: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

// One token signs links for the whole store, so a page of photos doesn't ask
// Vercel for each. It stays on the server; each link opens one file.
let signer: IssuedSignedToken | null = null;
async function signedLink(path: string, ms: number): Promise<string> {
  if (!signer || signer.validUntil < Date.now() + ms + 60_000) signer = await issueSignedToken({ operations: ["get"], validUntil: Date.now() + 6 * 3_600_000 });
  return (await presignUrl(signer, { operation: "get", pathname: path, access: "private", validUntil: Date.now() + ms })).presignedUrl;
}

/** Answers a request for the file itself. The caller has checked who's asking. */
export async function serveFile(agencyId: string, id: string, { download, range }: { download: boolean; range: string | null }): Promise<Response> {
  const row = await ready(agencyId, id);
  if (!row || !place()) return new Response("Not found", { status: 404 });
  if (place() === "disk") {
    return diskResponse(row.path, { "Content-Type": row.type, "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(row.name)}`, "Cache-Control": "private, max-age=300", "Content-Security-Policy": "default-src 'none'; sandbox" }, range);
  }
  // Long enough to watch a tour through; short for anything else.
  const ms = row.kind === "video" ? 2 * 3_600_000 : 10 * 60_000;
  const url = new URL(await signedLink(row.path, ms));
  if (download) url.searchParams.set("download", "1");
  return new Response(null, { status: 302, headers: { Location: url.toString(), "Cache-Control": download ? "private, no-store" : `private, max-age=${ms / 2000}` } });
}

/** Where a file is used, in words. It can't be deleted until it isn't. */
export async function usesOf(agencyId: string, id: string): Promise<{ label: string; href: string }[]> {
  const [walkthrough, priced, properties, records, tenancies, notices, assets, covers] = await Promise.all([
    prisma.walkthrough.findFirst({ where: { agencyId, rooms: { some: { photos: { some: { fileId: id } } } } }, select: { id: true, property: { select: { address: true } } } }),
    prisma.walkthroughItem.findMany({ where: { walkthrough: { agencyId }, priceUrl: fileHref(id) }, select: { name: true, walkthroughId: true } }),
    prisma.property.findMany({ where: { agencyId, OR: [{ photos: { has: fileSrc(id) } }, { videoUrl: fileSrc(id) }] }, select: { id: true, address: true, videoUrl: true } }),
    prisma.complianceRecord.findMany({ where: { agencyId, link: fileHref(id) }, select: { property: { select: { address: true } } } }),
    prisma.tenancy.findMany({ where: { agencyId, link: fileHref(id) }, select: { id: true, tenants: true } }),
    prisma.legalNotice.findMany({ where: { agencyId, link: fileHref(id) }, select: { tenancyId: true } }),
    prisma.asset.findMany({ where: { agencyId, OR: [{ photoFileId: id }, { link: fileHref(id) }, { priceUrl: fileHref(id) }] }, select: { id: true, name: true, propertyId: true } }),
    prisma.propertyCover.findMany({ where: { agencyId, link: fileHref(id) }, select: { propertyId: true, property: { select: { address: true } } } }),
  ]);
  return [
    ...(walkthrough ? [{ label: `The walkthrough of ${walkthrough.property.address}`, href: `/walkthroughs/${walkthrough.id}` }] : []),
    ...priced.map((i) => ({ label: `The receipt for ${i.name}, in Walkthroughs`, href: `/walkthroughs/${i.walkthroughId}` })),
    ...properties.map((p) => ({ label: `${p.videoUrl === fileSrc(id) ? "The video tour" : "A photo"} of ${p.address}`, href: `/properties/${p.id}#media` })),
    ...records.map((r) => ({ label: `A Compliance record for ${r.property?.address ?? "the agency"}`, href: "/compliance" })),
    ...tenancies.map((t) => ({ label: `The agreement with ${t.tenants}`, href: `/legals/${t.id}` })),
    ...assets.map((a) => ({ label: `${a.name}, in Assets`, href: `/properties/${a.propertyId}/assets/${a.id}` })),
    ...covers.map((c) => ({ label: `The insurance on ${c.property.address}`, href: `/properties/${c.propertyId}/assets#insurance` })),
    ...notices.map((n) => ({ label: "A notice in Legals", href: `/legals/${n.tenancyId}` })),
  ];
}

/** Erases a walkthrough's photos, once their records are gone. */
export async function eraseWalkthroughFiles(agencyId: string, ids: string[]): Promise<void> {
  const rows = await prisma.file.findMany({ where: { agencyId, id: { in: ids }, source: "walkthrough" } });
  for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map((row) => erase(row).catch((error) => console.error("files: couldn't erase", row.id, error))));
}

/** Everything a demo saved, before it's cleared. */
export async function eraseAgencyFiles(agencyId: string): Promise<void> {
  const rows = await prisma.file.findMany({ where: { agencyId }, select: { id: true, path: true } });
  for (let i = 0; i < rows.length; i += 10) await Promise.all(rows.slice(i, i + 10).map((row) => erase(row).catch((error) => console.error("files: couldn't erase", row.id, error))));
}

export async function deleteFile(agencyId: string, id: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const row = await ready(agencyId, id);
  if (!row) return { ok: false, error: "That file isn't there any more." };
  if (!place()) return { ok: false, error: NOT_READY };
  if ((await usesOf(agencyId, id)).length) return { ok: false, error: "It's still in use. Take it off there first, then delete it." };
  await erase(row);
  return { ok: true, name: row.name };
}

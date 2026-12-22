// What Docs can keep, shared by the browser and the server. Web pages and SVGs
// aren't on the list: opened from Docs, they could run someone's script.

export const FILE_KINDS = ["photo", "video", "pdf", "document"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const FILE_SOURCES = ["upload", "swarmp", "teamline", "compliance", "legals", "property", "walkthrough"] as const;
/** What the ordinary upload takes. Walkthrough photos only come from the live camera: see lib/walkthroughs/capture.ts. */
export const UPLOAD_SOURCES = FILE_SOURCES.filter((s) => s !== "walkthrough");
export type FileSource = (typeof FILE_SOURCES)[number];

export interface FileInfo {
  id: string;
  name: string;
  type: string;
  size: number;
  kind: FileKind;
  source: FileSource;
  propertyId: string | null;
  createdAt: string;
  /** Its page in Docs. */
  href: string;
}

const office = "application/vnd.openxmlformats-officedocument";
const TYPES: Record<string, { type: string; kind: FileKind }> = {
  jpg: { type: "image/jpeg", kind: "photo" },
  jpeg: { type: "image/jpeg", kind: "photo" },
  png: { type: "image/png", kind: "photo" },
  webp: { type: "image/webp", kind: "photo" },
  gif: { type: "image/gif", kind: "photo" },
  mp4: { type: "video/mp4", kind: "video" },
  m4v: { type: "video/mp4", kind: "video" },
  mov: { type: "video/quicktime", kind: "video" },
  webm: { type: "video/webm", kind: "video" },
  pdf: { type: "application/pdf", kind: "pdf" },
  docx: { type: `${office}.wordprocessingml.document`, kind: "document" },
  xlsx: { type: `${office}.spreadsheetml.sheet`, kind: "document" },
  pptx: { type: `${office}.presentationml.presentation`, kind: "document" },
  doc: { type: "application/msword", kind: "document" },
  xls: { type: "application/vnd.ms-excel", kind: "document" },
  txt: { type: "text/plain", kind: "document" },
  csv: { type: "text/csv", kind: "document" },
};

const accept = (kinds: readonly FileKind[]) => Object.entries(TYPES).filter(([, t]) => kinds.includes(t.kind)).map(([ext]) => `.${ext}`).join(",");
/** For a file input's `accept`. */
export const ACCEPT = accept(FILE_KINDS);
export const ACCEPT_PHOTOS = accept(["photo"]);
export const ACCEPT_VIDEO = accept(["video"]);
export const ACCEPT_PAPERWORK = accept(["photo", "pdf", "document"]);

const MB = 1024 * 1024;
export const MAX_BYTES: Record<FileKind, number> = { photo: 50 * MB, video: 500 * MB, pdf: 50 * MB, document: 50 * MB };

/** What someone sees, and downloads: no folders or control characters, and not endless. */
function tidyName(raw: string): string {
  const name = (raw.split(/[/\\]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (name.length <= 150) return name;
  const dot = name.lastIndexOf(".");
  return dot > 0 && name.length - dot <= 6 ? name.slice(0, 144) + name.slice(dot) : name.slice(0, 150);
}

export type CheckedFile = { name: string; type: string; kind: FileKind };

/** Goes by the name's ending, as browsers leave the type out for some files. `type` is used when the name has no ending. */
export function checkFile(input: { name: string; type?: string; size: number }): CheckedFile | { error: string } {
  let name = tidyName(input.name) || "file";
  let known = TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ""];
  if (!known && input.type) {
    const ext = Object.keys(TYPES).find((e) => TYPES[e]!.type === input.type);
    if (ext) {
      known = TYPES[ext]!;
      name = `${name}.${ext}`;
    }
  }
  if (!known) return { error: /\.hei[cf]$/i.test(name) ? `${name} is an iPhone photo (HEIC). Save it as a JPEG and try again.` : `Docs can't keep ${name}. It takes photos, videos (MP4, MOV or WebM), PDFs, Word, Excel, PowerPoint, text and CSV files.` };
  if (!Number.isInteger(input.size) || input.size <= 0) return { error: `${name} is empty.` };
  if (input.size > MAX_BYTES[known.kind]) return { error: `${name} is ${sizeLabel(input.size)}. The most for a ${KIND_LABEL[known.kind].toLowerCase()} is ${sizeLabel(MAX_BYTES[known.kind])}.` };
  return { name, ...known };
}

export const KIND_LABEL: Record<FileKind, string> = { photo: "Photo", video: "Video", pdf: "PDF", document: "File" };

export function sizeLabel(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * MB) return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;
  return `${(bytes / 1024 / MB).toFixed(1)} GB`;
}

/** A file's page in Docs. Forms that take a document's link take this too. */
export const fileHref = (id: string) => `/docs/files/${id}`;
/** The file itself, for people signed in to its agency: for img, video and downloads. */
export const fileSrc = (id: string) => `/api/files/${id}`;
/** The file's id in a link to its page in Docs, or null for a link elsewhere. */
export const idFromHref = (link: string | null) => /^\/docs\/files\/([a-z0-9]{10,40})$/.exec(link ?? "")?.[1] ?? null;
export const isFileHref = (link: string) => /^\/docs\/files\/[a-z0-9]{10,40}$/.test(link);
/** The id in a `fileSrc`, or null for any other link. */
export const idFromSrc = (src: string) => /^\/api\/files\/([a-z0-9]{10,40})$/.exec(src)?.[1] ?? null;

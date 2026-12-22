import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, ExternalLink, FileText } from "lucide-react";

import { UseOnProperty } from "@/components/files/UseOnProperty";
import { buttonClass, Card, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { onProperty } from "@/lib/files/library";
import { fileInfo, usesOf } from "@/lib/files/store";
import { fileSrc, KIND_LABEL, sizeLabel, type FileSource } from "@/lib/files/types";

import { deleteFileAction, saveFileAction } from "../../actions";

export const metadata = { title: "File" };
export const dynamic = "force-dynamic";

const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const FROM: Record<FileSource, string> = { upload: "Docs", swarmp: ASSISTANT, teamline: "Teamline", compliance: "Compliance", legals: "Legals", property: "a property", walkthrough: "a walkthrough" };

export default async function FilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { saved, error } = await searchParams;
  const file = await fileInfo(user.agencyId, id);
  if (!file) notFound();
  const [row, properties, uses] = await Promise.all([
    prisma.file.findUniqueOrThrow({ where: { id }, select: { createdById: true } }),
    prisma.property.findMany({ where: { agencyId: user.agencyId }, select: { id: true, address: true, photos: true, videoUrl: true }, orderBy: { address: "asc" } }),
    usesOf(user.agencyId, id),
  ]);
  const by = row.createdById ? await prisma.user.findFirst({ where: { id: row.createdById, agencyId: user.agencyId }, select: { firstName: true, lastName: true } }) : null;
  const property = properties.find((p) => p.id === file.propertyId);
  const src = fileSrc(file.id);
  return (
    <div className="pt-4 md:pt-8">
      <Link href="/docs" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> Docs</Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="headline break-words text-2xl md:text-3xl">{file.name}</h1>
          <p className="tabular mt-1.5 text-sm text-slate-500">{KIND_LABEL[file.kind]}, {sizeLabel(file.size)}. Added {when.format(new Date(file.createdAt))}{by ? ` by ${by.firstName} ${by.lastName}` : file.source === "swarmp" ? ` by ${ASSISTANT}` : ""}{file.source === "upload" ? "" : `, from ${FROM[file.source]}`}.</p>
        </div>
        <a href={`${src}?download=1`} className={buttonClass}><Download className="h-4 w-4" aria-hidden="true" /> Download</a>
      </div>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {saved ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Saved.</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px] xl:gap-6">
        <Card className="overflow-hidden">
          {file.kind === "photo" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={file.name} className="max-h-[75vh] w-full bg-slate-50 object-contain" />
          ) : file.kind === "video" ? (
            <video src={src} controls playsInline preload="metadata" className="max-h-[75vh] w-full bg-slate-900" />
          ) : (
            <div className="flex flex-col items-center gap-4 bg-slate-50 px-6 py-20 text-center">
              <FileText className="h-10 w-10 text-slate-400" strokeWidth={1.4} aria-hidden="true" />
              {file.kind === "pdf" ? <a href={src} target="_blank" rel="noreferrer" className={subtleButtonClass}><ExternalLink className="h-4 w-4" aria-hidden="true" /> Open the PDF</a> : <p className="text-sm text-slate-500">Download it to open it.</p>}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <form action={saveFileAction} className="space-y-3">
              <input type="hidden" name="recordId" value={file.id} />
              <div><label htmlFor="name" className={labelClass}>Name</label><input id="name" name="name" required maxLength={150} defaultValue={file.name} className={`mt-1 ${inputClass}`} /></div>
              <div><label htmlFor="propertyId" className={labelClass}>Property</label><select id="propertyId" name="propertyId" defaultValue={file.propertyId ?? ""} className={`mt-1 ${inputClass}`}><option value="">None</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}</select></div>
              <button className={subtleButtonClass}>Save</button>
            </form>
            {property ? <p className="mt-4 text-sm"><Link href={`/properties/${property.id}`} className="underline">Open the property</Link></p> : null}
            {property && (file.kind === "photo" || file.kind === "video") && !onProperty(property, file.id) ? <UseOnProperty propertyId={property.id} photos={property.photos} videoUrl={property.videoUrl} src={src} kind={file.kind} /> : null}
          </Card>
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-slate-900">{uses.length ? "Where it's used" : "Delete"}</h2>
            {uses.length ? (
              <>
                <ul className="mt-2 space-y-1.5 text-sm">{uses.map((u, i) => <li key={i}><Link href={u.href} className="underline">{u.label}</Link></li>)}</ul>
                <p className="mt-3 text-xs text-slate-500">Take it off there before deleting it.</p>
              </>
            ) : (
              <details className="mt-1 text-sm text-slate-500">
                <summary className="w-fit cursor-pointer hover:text-slate-900">Delete this file</summary>
                <form action={deleteFileAction} className="mt-3">
                  <input type="hidden" name="recordId" value={file.id} />
                  <p className="mb-3">It goes for everyone in the agency, and can&apos;t be brought back.</p>
                  <button className={`${subtleButtonClass} hover:border-red-300 hover:text-red-700`}>Delete for good</button>
                </form>
              </details>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

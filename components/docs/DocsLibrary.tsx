import Link from "next/link";
import { FileSpreadsheet, FileText, Film, Image as ImageIcon, PenLine, Search } from "lucide-react";

import { UploadButton } from "@/components/files/UploadButton";
import { PageTitle } from "@/components/PageTitle";
import { Badge, buttonClass, EmptyState, inputClass, subtleButtonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { isShow, library, SHOW, type LibraryItem } from "@/lib/files/library";
import { filesReady } from "@/lib/files/store";
import { ACCEPT } from "@/lib/files/types";
import { cn } from "@/lib/utils";

const PAGE = 48;
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
const ICON: Record<LibraryItem["kind"], typeof FileText> = { written: PenLine, photo: ImageIcon, video: Film, pdf: FileText, document: FileSpreadsheet };

export type DocsSearch = Promise<{ q?: string; show?: string; property?: string; take?: string; deleted?: string }>;

/**
 * The agency's files, stored once and shown in two places: Docs, with
 * Tenurage's features, and Docs in Cornerstone, which every product shares.
 * Tenurage is the only product so far, so both show the same. When there's
 * another, Docs keeps to Tenurage's files and Cornerstone's has everyone's.
 */
export async function DocsLibrary({ at, description, searchParams }: { at: "/docs" | "/cornerstone/docs"; description: string; searchParams: DocsSearch }) {
  const user = await requireUser();
  const sp = await searchParams;
  const q = String(sp.q ?? "").slice(0, 100);
  const show = isShow(sp.show) ? sp.show : undefined;
  const take = Math.min(480, Math.max(PAGE, Number(sp.take) || PAGE));
  const properties = await prisma.property.findMany({ where: { agencyId: user.agencyId }, select: { id: true, address: true }, orderBy: { address: "asc" } });
  const property = properties.find((p) => p.id === sp.property);
  const { items, more } = await library(user.agencyId, { query: q, show, propertyId: property?.id, take });
  const url = (change: Record<string, string | undefined>) => {
    const params = new URLSearchParams(Object.entries({ q, show, property: property?.id, ...change }).filter((e): e is [string, string] => !!e[1]));
    return params.size ? `${at}?${params}` : at;
  };
  const narrowed = !!(q || show || property);
  const ready = filesReady();

  return (
    <>
      <PageTitle
        title="Docs"
        description={description}
        actions={
          <>
            <Link href={property ? `/docs/new?property=${property.id}` : "/docs/new"} className={subtleButtonClass}><PenLine className="h-4 w-4" aria-hidden="true" /> Write a document</Link>
            {ready ? <UploadButton label="Upload files" accept={ACCEPT} source="upload" propertyId={property?.id} multiple className={buttonClass} /> : null}
          </>
        }
      />
      {sp.deleted ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Deleted.</p> : null}
      {ready ? null : <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">Uploading files isn&apos;t switched on yet. Written documents work as usual.</p>}

      <form action={at} className="flex flex-wrap items-center gap-2">
        {show ? <input type="hidden" name="show" value={show} /> : null}
        <label className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input key={q} type="search" name="q" defaultValue={q} placeholder="Search names, letters and addresses" aria-label="Search Docs" className={`${inputClass} pl-10`} />
        </label>
        <select key={property?.id ?? ""} name="property" defaultValue={property?.id ?? ""} aria-label="Property" className={`${inputClass} w-full sm:w-64`}>
          <option value="">Every property</option>
          {properties.map((p) => <option key={p.id} value={p.id}>{p.address}</option>)}
        </select>
        <button className={subtleButtonClass}>Search</button>
      </form>
      <nav aria-label="Kinds of document" className="mb-6 mt-3 flex gap-2 overflow-x-auto pb-1">
        {[{ slug: undefined, label: "Everything" }, ...SHOW].map((s) => (
          <Link key={s.label} href={url({ show: s.slug })} aria-current={show === s.slug ? "page" : undefined} className={cn("whitespace-nowrap rounded-full px-3.5 py-2 text-sm", show === s.slug ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>{s.label}</Link>
        ))}
      </nav>

      {items.length === 0 ? (
        narrowed
          ? <EmptyState icon={Search} title="Nothing found" description="Try other words, or look at everything." action={<Link href={at} className={subtleButtonClass}>Show everything</Link>} />
          : <EmptyState icon={FileText} title="Nothing here yet" description={ready ? "Upload a file, or write a document from a property's own details." : "Write a document from a property's own details."} />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 xl:grid-cols-4">
          {items.map((i) => {
            const Icon = ICON[i.kind];
            return (
              <li key={i.key} className="min-w-0">
                <Link href={i.href} className="flex h-full flex-col overflow-hidden rounded-card border border-line bg-white transition duration-200 hover:border-slate-300 hover:shadow-card-hover">
                  <span className="relative flex aspect-[16/10] items-center justify-center bg-slate-50 text-slate-400">
                    {i.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.photo} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                    ) : <Icon className="h-8 w-8" strokeWidth={1.4} aria-hidden="true" />}
                    {i.draft ? <span className="absolute right-2.5 top-2.5"><Badge tone="amber">Draft</Badge></span> : null}
                  </span>
                  <span className="flex flex-1 flex-col gap-0.5 p-3 sm:p-4">
                    <span className="line-clamp-2 break-words text-sm font-medium text-slate-900">{i.title}</span>
                    <span className="text-xs text-slate-500">{i.about}</span>
                    {i.property ? <span className="truncate text-xs text-slate-500">{i.property}</span> : null}
                    <span className="tabular mt-auto pt-1 text-xs text-slate-500">{when.format(i.at)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {more && take < 480 ? <div className="mt-6 text-center"><Link href={url({ take: String(take + PAGE) })} scroll={false} className={subtleButtonClass}>Show more</Link></div> : null}
    </>
  );
}

import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Badge } from "@/components/ui";
import { STATE_TONE, type Status } from "@/lib/compliance";
import type { OwnerItem } from "@/lib/legals/owners";
import { cn } from "@/lib/utils";

export const panel = "rounded-card border border-line bg-white p-5 md:p-7";
export const h2 = "text-lg font-semibold tracking-[-0.01em]";

export const Back = ({ href, children }: { href: string; children: React.ReactNode }) => <Link href={href} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="h-4 w-4" /> {children}</Link>;

export function Messages({ saved, error }: { saved?: string; error?: string }) {
  return (
    <>
      {error ? <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {saved ? <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Saved.</p> : null}
    </>
  );
}

/** What one record still needs, with why. */
export function Needs({ title, items, children }: { title: string; items: OwnerItem[]; children?: React.ReactNode }) {
  return (
    <section className={panel}>
      <h2 className={h2}>{title}</h2>
      <ul className="mt-1">
        {items.map((i) => (
          <li key={i.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t border-slate-200 py-4 first:border-t-0">
            <div className="min-w-0 max-w-md"><p className="text-[15px] font-medium">{i.label}</p><p className="text-sm text-slate-500">{i.help}</p></div>
            <Badge tone={STATE_TONE[i.status.state]} className="tabular">{i.status.label}</Badge>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}

export interface RowProps {
  id: string;
  href: string;
  title: string;
  detail?: string;
  /** Plain words on the right. */
  note?: string;
  status?: Status | null;
}

/** A list of records, each a link. */
export function Rows({ title, note, count, rows, action }: { title: string; note?: string; count?: number; rows: RowProps[]; action?: React.ReactNode }) {
  return (
    <section className={panel}>
      <div className="flex items-start justify-between gap-3">
        <h2 className={h2}>{title} <span className="tabular text-[13px] font-normal text-slate-500">{count ?? rows.length}</span></h2>
        {action}
      </div>
      {note ? <p className="text-sm text-slate-500">{note}</p> : null}
      <ul className="mt-1">
        {rows.map((r) => (
          <li key={r.id} className="border-t border-slate-200 first:border-t-0">
            <Link href={r.href} className="group flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
              <span className="min-w-0"><span className="block break-words text-[15px] font-medium group-hover:underline">{r.title}</span>{r.detail ? <span className="block break-words text-sm text-slate-500">{r.detail}</span> : null}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {r.note ? <span className="tabular text-sm text-slate-500">{r.note}</span> : null}
                {r.status ? <Badge tone={STATE_TONE[r.status.state]} className="tabular">{r.status.label}</Badge> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Which of a list to show, as links. */
export function Pills({ path, value, options }: { path: string; value: string; options: { value: string; label: string }[] }) {
  return (
    <nav aria-label="Show" className="flex flex-wrap gap-1.5">
      {options.map((o) => <Link key={o.value} href={o.value ? `${path}?show=${o.value}` : path} aria-current={o.value === value ? "page" : undefined} className={cn("rounded-full px-3.5 py-1.5 text-sm", o.value === value ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900")}>{o.label}</Link>)}
    </nav>
  );
}

export function Details({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="mt-3 space-y-3 text-sm">
      {rows.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="whitespace-pre-line break-words">{value}</dd></div>)}
    </dl>
  );
}

export const DocLink = ({ href }: { href: string }) => <a href={href} target="_blank" rel="noreferrer" className="font-medium underline">Open the document</a>;

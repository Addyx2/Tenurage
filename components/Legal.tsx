import Link from "next/link";
import { notFound } from "next/navigation";

import { TenurageWordmark } from "@/components/Brand";
import { COMPANY, LEGAL_UPDATED, legalReady, legalVisible } from "@/lib/company";

/** The privacy policy and terms: one narrow column, with the company's details at the foot. */
export function LegalPage({ title, intro, children }: { title: string; intro: React.ReactNode; children: React.ReactNode }) {
  if (!legalVisible) notFound();
  return (
    <div className="mx-auto max-w-[720px] px-6 py-10 md:py-16">
      <Link href="/" aria-label="Tenurage"><TenurageWordmark /></Link>
      {legalReady ? null : <p className="mt-8 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">Draft. The highlighted company details are missing, so this page isn&apos;t on the live site.</p>}
      <main className="mt-10">
        <h1 className="headline text-4xl md:text-[52px]">{title}</h1>
        <p className="mt-3 text-sm text-slate-500">Last updated {LEGAL_UPDATED}</p>
        <div className="mt-6 text-[17px] leading-relaxed text-slate-700">{intro}</div>
        {children}
      </main>
      <footer className="mt-14 border-t border-slate-200 pt-6 text-sm leading-relaxed text-slate-500">
        <p>{COMPANY.name}, registered in England and Wales, company number <Detail value={COMPANY.number} missing="company number" />. Registered office: <Detail value={COMPANY.address} missing="registered address" />.{COMPANY.ico ? ` ICO registration ${COMPANY.ico}.` : ""}</p>
        <p className="mt-2 flex gap-4"><Link href="/privacy" className="underline">Privacy policy</Link><Link href="/terms" className="underline">Terms</Link></p>
      </footer>
    </div>
  );
}

function Detail({ value, missing }: { value: string; missing: string }) {
  return value ? <>{value}</> : <mark className="rounded bg-amber-200 px-1 text-amber-950">[{missing}]</mark>;
}

export function Email() {
  return COMPANY.email ? <a href={`mailto:${COMPANY.email}`} className="font-medium text-slate-900 underline">{COMPANY.email}</a> : <Detail value="" missing="contact email" />;
}

export function Section({ id, title, children }: { id?: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-8 space-y-3 text-[16px] leading-relaxed text-slate-700 [&_li]:mt-1.5 [&_strong]:font-semibold [&_strong]:text-slate-900 [&_ul]:list-disc [&_ul]:pl-5">
      <h2 className="text-xl font-semibold tracking-[-0.015em] text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

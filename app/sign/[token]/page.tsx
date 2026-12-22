import { notFound } from "next/navigation";

import { street } from "@/components/PropertyCard";
import { Viewer } from "@/components/walkthroughs/Viewer";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toSign, type Note } from "@/lib/walkthroughs/sign";
import { viewRoom } from "@/lib/walkthroughs/view";

import { signAction } from "./actions";
import { SignForm } from "./SignForm";

export const metadata = { title: "Move-in record", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export const dynamic = "force-dynamic";

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric" });
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const h2 = "text-xl font-semibold tracking-[-0.01em]";

/** A move-in record, for the tenant who has been asked to agree it. Afterwards the same link is their copy. */
export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const s = await toSign(token);
  if (!s || !s.walkthrough.rooms.length) notFound();
  const w = s.walkthrough;
  // The office looking at the link isn't the tenant opening it.
  if (!s.openedAt && !(await getSessionUser())) await prisma.walkthroughSignOff.updateMany({ where: { id: s.id, openedAt: null }, data: { openedAt: new Date() } });
  const notes = s.notes as unknown as Note[];
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-6 md:pt-10">
      <p className="text-sm text-slate-600">{s.agency.name}{s.agency.phone ? <>, <a href={`tel:${s.agency.phone.replace(/\s+/g, "")}`} className="font-medium text-slate-900 underline">{s.agency.phone}</a></> : null}</p>
      <h1 className="headline mt-4 text-3xl md:text-[44px]">{street(w.property.address)}.<span className="text-slate-400"> As you moved in.</span></h1>
      <p className="mt-3 text-[15px] text-slate-600">{s.signedAt ? `Signed by ${s.signedName} on ${when.format(s.signedAt)}. Keep this link: it's your copy.` : `${s.name}, this is how your home was photographed on ${day.format(w.createdAt)}. Look round each room, check the list, then sign at the bottom. It helps you as much as the landlord if there's a question about the deposit later.`}</p>
      <Viewer rooms={w.rooms.map((r) => viewRoom(r, w.items, { sign: token }))} label={`${w.property.address} as you moved in`} className="-mx-4 mt-5 h-[60dvh] md:mx-0 md:rounded-[28px]" />

      <section className="mt-8">
        <h2 className={h2}>What&apos;s here</h2>
        {w.rooms.map((r) => {
          const items = w.items.filter((i) => i.roomId === r.id);
          const close = r.photos.filter((p) => p.shot === -1);
          return (
            <section key={r.id} aria-label={r.name} className="mt-5">
              <h3 className="text-[15px] font-semibold">{r.name}</h3>
              {items.length ? <ul className="mt-1">{items.map((i) => <li key={i.id} className="border-t border-slate-200 py-2.5 text-sm"><span className="font-medium">{i.quantity > 1 ? `${i.quantity} × ` : ""}{i.name}</span>{i.condition ? <span className="block text-slate-500">{i.condition}</span> : null}</li>)}</ul> : <p className="mt-1 text-sm text-slate-500">Nothing listed. The photos show the room.</p>}
              {close.length ? <ul className="mt-2 flex flex-wrap gap-2">{close.map((p, i) => (
                <li key={p.id}><a href={`/api/walkthroughs/photos/${p.id}?sign=${token}`} target="_blank" rel="noreferrer" className="block h-20 w-20 overflow-hidden rounded-xl bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/walkthroughs/photos/${p.id}?sign=${token}`} alt={`${items.find((x) => x.photoId === p.id)?.name ?? `Close-up ${i + 1}`}, up close`} loading="lazy" className="h-full w-full object-cover" />
                </a></li>
              ))}</ul> : null}
            </section>
          );
        })}
      </section>

      {s.signedAt ? (
        <section className="mt-10 rounded-card border border-line bg-white p-5 md:p-7">
          <h2 className={h2}>Your signature</h2>
          <p className="mt-2 text-sm">{s.signedName}, {when.format(s.signedAt)}</p>
          {notes.length ? <><p className="mt-4 text-sm text-slate-500">You said:</p><ul className="mt-1 space-y-2 text-sm">{notes.map((n, i) => <li key={i} className="whitespace-pre-line break-words">{n.room ? <strong className="font-medium">{n.room}: </strong> : null}{n.text}</li>)}</ul></> : <p className="mt-2 text-sm text-slate-500">You didn&apos;t raise anything.</p>}
          <p className="mt-4 break-all text-xs text-slate-500">Record {w.seal}. Signature {s.proof}.</p>
        </section>
      ) : (
        <section id="sign" className="mt-10 rounded-card border border-line bg-white p-5 md:p-7">
          <h2 className={h2}>Is it right?</h2>
          <SignForm rooms={w.rooms.map((r) => r.name)} agency={s.agency.name} action={signAction.bind(null, token)} />
        </section>
      )}
    </main>
  );
}

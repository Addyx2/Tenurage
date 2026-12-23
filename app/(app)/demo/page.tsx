import { PageTitle } from "@/components/PageTitle";
import { buttonClass, Card, subtleButtonClass } from "@/components/ui";
import { ASSISTANT } from "@/lib/assistant";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";

import { leaveDemoAction, openDemoAction, restartDemoAction } from "./actions";
import { DemoButton } from "./DemoButton";

export const metadata = { title: "Demo" };
export const dynamic = "force-dynamic";
// Filling one makes a couple of hundred records.
export const maxDuration = 60;

const made = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "long", day: "numeric", month: "long" });

/** Opens an agency full of made-up examples, to show someone Tenurage. */
export default async function DemoPage() {
  const user = await requireAdmin();
  const inside = !!user.agency.demoForId;
  const demo = inside ? user.agency : await prisma.agency.findUnique({ where: { demoForId: user.id }, select: { createdAt: true } });
  return (
    <>
      <PageTitle title="Demo." subtitle="Show someone Tenurage." description="An agency full of made-up examples, kept apart from your own." />
      <Card className="max-w-2xl space-y-4 p-5 text-sm md:p-7">
        <ul className="list-disc space-y-2 pl-5 text-slate-600">
          <li>It has homes, applicants, tenancies, repairs, rent, offers and messages to click through and change.</li>
          <li>Nobody is texted, called or emailed. Texts show as sent, and go nowhere.</li>
          <li>To show Swarmp Push booking a viewing, open an applicant&apos;s conversation and reply as them.</li>
          <li>{ASSISTANT}&apos;s answers are real, so they use your agency&apos;s credits.</li>
          <li>Change its name in Settings to put someone&apos;s own agency on it.</li>
        </ul>
        {demo ? <p className="text-slate-500">Its dates count from {made.format(demo.createdAt)}. Start again for fresh ones. That clears any changes made in the demo.</p> : null}
        <div className="flex flex-wrap gap-2">
          {inside ? <form action={leaveDemoAction}><button className={buttonClass}>Leave the demo</button></form> : <form action={openDemoAction}><DemoButton label="Open the demo" busy={demo ? "Opening…" : "Filling it, a few seconds…"} className={buttonClass} /></form>}
          {demo ? <form action={restartDemoAction}><DemoButton label="Start again" busy="Filling it, a few seconds…" className={subtleButtonClass} /></form> : null}
        </div>
      </Card>
    </>
  );
}

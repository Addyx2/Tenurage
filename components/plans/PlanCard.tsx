import { Check } from "lucide-react";

import { limitWords, type Plan } from "@/lib/plans/plans";
import { cn } from "@/lib/utils";

/** One plan: its price, its limits and what comes with it. The button is the caller's. */
export function PlanCard({ plan, best = false, note, children }: { plan: Plan; best?: boolean; note?: string; children?: React.ReactNode }) {
  const limits = limitWords(plan);
  return (
    <article aria-label={plan.name} className={cn("flex h-full flex-col rounded-[24px] border bg-white p-6 text-left", best ? "border-slate-900 shadow-float" : "border-line")}>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-slate-900">{plan.name.replace("Cornerstone ", "")}</h3>
        {note ? <span className="rounded-full bg-slate-900 px-2.5 py-1 text-xs font-medium text-white">{note}</span> : null}
      </div>
      <p className="mt-1 min-h-10 text-sm text-slate-500">{plan.for}</p>
      <p className="mt-4 flex items-baseline gap-1.5">
        {plan.price === null ? <span className="font-display text-[34px] font-medium tracking-[-0.035em] text-slate-900">Let&apos;s talk</span> : <><span className="tabular font-display text-[44px] font-medium leading-none tracking-[-0.035em] text-slate-900">£{plan.price}</span><span className="text-sm text-slate-500">a month</span></>}
      </p>
      <div className="mt-5">{children}</div>
      <ul className="mt-6 space-y-2 border-t border-line pt-5 text-sm font-medium text-slate-900">
        <li>{limits.people}</li>
        <li>{limits.properties}</li>
        <li>{limits.credits}</li>
        <li>{limits.storage}</li>
      </ul>
      <ul className="mt-5 space-y-2.5 text-sm text-slate-600">
        {plan.extras.map((x) => <li key={x} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-900" aria-hidden="true" />{x}</li>)}
      </ul>
    </article>
  );
}

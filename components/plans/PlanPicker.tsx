import { ChevronDown } from "lucide-react";

import { limitWords, type Plan } from "@/lib/plans/plans";
import { cn } from "@/lib/utils";

const pill = "flex shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2.5 text-sm";

/** Changing plan in one line: open it, scroll along, and tap one. `now` is the plan they're on, and `next` the one they've chosen for next month. `owed` when they aren't paying, so theirs can be picked too. */
export function PlanPicker({ plans, now, next, owed, enterprise, action, children }: { plans: Plan[]; now: string; next: string | null; owed: boolean; enterprise: string; action: (form: FormData) => Promise<void>; children?: React.ReactNode }) {
  return (
    <details id="plans" className="group mt-4">
      <summary className="flex cursor-pointer list-none w-fit items-center gap-1.5 py-1 text-sm font-medium text-slate-900 [&::-webkit-details-marker]:hidden">Change plan <ChevronDown className="h-4 w-4 text-slate-500 transition group-open:rotate-180" aria-hidden="true" /></summary>
      <form action={action} aria-label="Plans" className="-mx-6 mt-3 flex snap-x scroll-px-6 gap-2 overflow-x-auto px-6 pb-2">
        {plans.map((p) => {
          const words = limitWords(p);
          const on = p.key === now && !next && !owed;
          return (
            <button key={p.key} name="plan" value={p.key} disabled={on || p.key === next} aria-current={on || undefined} className={cn(pill, on ? "border-slate-900 bg-slate-900 text-white" : "border-line bg-white text-slate-900 hover:border-slate-400 disabled:opacity-60")}>
              <span className="font-medium">{p.name.replace("Cornerstone ", "")}</span>
              <span className="tabular">£{p.price}</span>
              <span className={on ? "text-slate-300" : "text-slate-500"}>{on ? "Your plan" : p.key === next ? "From the 1st" : p.key === now && next ? "Stay on this one" : `${words.people}, ${words.properties.toLowerCase()}`}</span>
            </button>
          );
        })}
        <a href={`mailto:${enterprise}?subject=${encodeURIComponent("Cornerstone Enterprise")}`} className={cn(pill, "border-line bg-white text-slate-900 hover:border-slate-400")}><span className="font-medium">Enterprise</span><span className="text-slate-500">Email us</span></a>
      </form>
      {children}
    </details>
  );
}

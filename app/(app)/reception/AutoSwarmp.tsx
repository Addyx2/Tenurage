"use client";

import Link from "next/link";
import { useFormStatus } from "react-dom";

import { cn } from "@/lib/utils";

import { autoSwarmpAction } from "./actions";

/** The switch that lets Swarmp triage and answer enquiries by itself. */
export function AutoSwarmp({ on, ready, setUp, waiting }: { on: boolean; ready: boolean; setUp: boolean; waiting: number }) {
  return (
    <form action={autoSwarmpAction} className="mb-6 flex items-center justify-between gap-4 rounded-card border border-line bg-white px-5 py-4">
      <input type="hidden" name="auto" value={on ? "off" : "on"} />
      <div id="auto-swarmp-help" className="min-w-0">
        <p className="text-[15px] font-medium">Auto-Swarmp</p>
        <p className="mt-0.5 text-sm text-slate-500">
          {!setUp ? <>Swarmp texts people through Swarmp Push. <Link href="/push/settings" className="font-medium text-slate-900 underline">Set that up first</Link>.</> : on ? "Swarmp triages new enquiries, texts people back and books them in. Turn it off to triage them yourself." : `Turn it on and Swarmp triages enquiries, texts people back and books them in${waiting ? ", starting with those waiting" : ""}.`}
        </p>
      </div>
      <Switch on={on} disabled={!ready && !on} />
    </form>
  );
}

function Switch({ on, disabled }: { on: boolean; disabled: boolean }) {
  const { pending } = useFormStatus();
  // Moves as soon as it's pressed.
  const shown = pending ? !on : on;
  return (
    <button type="submit" role="switch" aria-checked={shown} aria-label="Auto-Swarmp" aria-describedby="auto-swarmp-help" disabled={disabled || pending} className={cn("relative h-8 w-14 shrink-0 rounded-full transition disabled:cursor-not-allowed", shown ? "bg-emerald-600" : "bg-slate-300", disabled && "opacity-50")}>
      <span className={cn("absolute left-1 top-1 h-6 w-6 rounded-full bg-white shadow transition-transform", shown && "translate-x-6")} />
    </button>
  );
}

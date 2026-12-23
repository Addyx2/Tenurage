"use client";

import { useActionState } from "react";

import { subtleButtonClass } from "@/components/ui";

import { checkSealAction } from "../actions";

/** Works the lock's fingerprint out again, from the photos up. */
export function SealCheck({ walkthroughId }: { walkthroughId: string }) {
  const [state, action, pending] = useActionState(checkSealAction, {} as { said?: string; ok?: boolean });
  return (
    <form action={action} className="mt-3">
      <input type="hidden" name="walkthroughId" value={walkthroughId} />
      <button disabled={pending} className={`${subtleButtonClass} py-2`}>{pending ? "Checking every photo…" : "Check nothing has changed"}</button>
      {state.said ? <p role="status" className={`mt-2 text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>{state.said}</p> : null}
    </form>
  );
}

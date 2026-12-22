"use client";

import { useActionState } from "react";

import { memberLinkAction, type MemberLinkState } from "./actions";

/** A link an admin can pass on, for a team member to choose a new password. */
export function MemberLink({ id }: { id: string }) {
  const [state, action, pending] = useActionState<MemberLinkState, FormData>(memberLinkAction, {});
  if (state.link) return <LinkBox link={state.link} note={state.emailed ? "Emailed to them too." : undefined} />;
  return (
    <form action={action}>
      <input type="hidden" name="recordId" value={id} />
      <button disabled={pending} className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:border-brand-300">{pending ? "Making…" : "Password link"}</button>
      {state.error ? <p role="alert" className="mt-1 text-xs text-red-700">{state.error}</p> : null}
    </form>
  );
}

export function LinkBox({ link, note }: { link: string; note?: string }) {
  return (
    <span className="block text-left">
      <input readOnly value={link} aria-label="Password link" onFocus={(e) => e.currentTarget.select()} className="w-full min-w-48 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs" />
      <span className="mt-1 block text-xs text-slate-500">Send it to them privately. It works once, for 3 days.{note ? ` ${note}` : ""}</span>
    </span>
  );
}

"use client";

import { buttonClass } from "@/components/ui";

/** What people see when a page breaks. The reference finds the error in the logs. */
export function ErrorNotice({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto flex min-h-[50vh] max-w-sm flex-col justify-center px-6 py-16">
      <h1 className="headline text-3xl">Something went wrong.</h1>
      <p className="mb-6 mt-2 text-sm text-slate-500">Nothing you&apos;d saved is lost. Check whether your last change went through before you repeat it.{error.digest ? ` Reference: ${error.digest}` : ""}</p>
      <div><button type="button" onClick={reset} className={buttonClass}>Try again</button></div>
    </div>
  );
}

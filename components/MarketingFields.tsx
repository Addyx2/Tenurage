"use client";

import { useState } from "react";

import { inputClass, labelClass } from "@/components/ui";

/** For a form that adds someone: whether they've agreed to marketing texts, and how. */
export function MarketingFields({ agreed, how }: { agreed: boolean; how: string }) {
  const [on, setOn] = useState(agreed);
  return (
    <div className="sm:col-span-2">
      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="marketing" checked={on} onChange={(e) => setOn(e.target.checked)} /> They&apos;ve agreed to marketing texts</label>
      <p className="mt-1 text-xs text-slate-500">Without this, Swarmp Push won&apos;t text them homes they haven&apos;t asked about.</p>
      {on ? <div className="mt-3"><label className={labelClass} htmlFor="marketingHow">How they agreed</label><input id="marketingHow" name="marketingHow" required maxLength={200} defaultValue={how} placeholder="Ticked the box for texts on our website form" className={`mt-1 ${inputClass}`} /></div> : null}
    </div>
  );
}

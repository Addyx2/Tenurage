"use client";

import { Search } from "lucide-react";
import { useActionState, useEffect } from "react";

import { DocumentField } from "@/components/files/DocumentField";
import { inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import { poundsLabel } from "@/lib/pounds";
import type { PriceState } from "@/lib/walkthroughs/price-step";

interface Priced {
  id: string;
  name: string;
  brand: string;
  model: string;
  pricePence: number | null;
  priceSource: string | null;
  priceUrl: string | null;
}

/** Finds, checks or types what something costs new. `save` is the page's own action, through priceStep. */
export function PriceForm({ item, canSearch, save, done }: { item: Priced; canSearch: boolean; save: (prev: PriceState, form: FormData) => Promise<PriceState>; done: () => void }) {
  const [state, action, pending] = useActionState<PriceState, FormData>(save, {});
  useEffect(() => { if (state.saved) done(); }, [state.saved, done]);
  const at = (name: string) => `${item.id}-${name}`;
  const v = (name: string, otherwise: string) => state.values?.[name] ?? otherwise;
  const typed = item.priceSource === "typed" || item.priceSource === "receipt";
  return (
    <div className="grid gap-5" key={state.attempt}>
      {canSearch ? (
        <form action={action}>
          <input type="hidden" name="itemId" value={item.id} />
          <label className={labelClass} htmlFor={at("query")}>Search shops</label>
          <div className="mt-1 flex gap-2"><input id={at("query")} name="query" required maxLength={200} defaultValue={v("query", [item.brand, item.model, item.name].filter(Boolean).join(" "))} className={`${inputClass} min-w-0 flex-1`} /><button name="do" value="search" disabled={pending} className={subtleButtonClass}><Search className="h-4 w-4" aria-hidden="true" /> {pending ? "Looking…" : "Search"}</button></div>
          {state.choices ? (
            <ul aria-label="Prices found" className="mt-3 rounded-xl border border-slate-200 bg-white">
              {state.choices.map((c) => (
                <li key={c.token} className="flex items-center gap-3 border-t border-slate-200 px-3 py-2.5 text-sm first:border-t-0">
                  <span className="min-w-0 flex-1"><a href={c.url} target="_blank" rel="noreferrer" className="block truncate font-medium hover:underline">{c.title}</a><span className="text-xs text-slate-500">{c.shop}</span></span>
                  <span className="tabular font-semibold">{poundsLabel(c.pence)}</span>
                  <button name="do" value={`choose:${c.token}`} formNoValidate disabled={pending} className={`${subtleButtonClass} px-3 py-1.5`}>Use</button>
                </li>
              ))}
            </ul>
          ) : null}
        </form>
      ) : null}
      <form action={action}>
        <input type="hidden" name="itemId" value={item.id} />
        <label className={labelClass} htmlFor={at("address")}>{canSearch ? "Or check a shop's page" : "Check a shop's page"}</label>
        <div className="mt-1 flex gap-2"><input id={at("address")} name="address" type="url" required placeholder="https://…" defaultValue={v("address", "")} className={`${inputClass} min-w-0 flex-1`} /><button name="do" value="shop" disabled={pending} className={subtleButtonClass}>{pending ? "Checking…" : "Check"}</button></div>
        <p className="mt-1 text-xs text-slate-500">Paste the page for the same product. Tenurage opens it and records the price, the shop and the day.</p>
      </form>
      <form action={action} className="border-t border-slate-200 pt-4">
        <input type="hidden" name="itemId" value={item.id} />
        <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
          <div><label className={labelClass} htmlFor={at("price")}>Or type it, for one</label><input id={at("price")} name="price" inputMode="decimal" placeholder="349.99" defaultValue={v("price", typed && item.pricePence !== null ? (item.pricePence / 100).toFixed(2) : "")} className={`mt-1 ${inputClass}`} /></div>
          <DocumentField label="Receipt (optional)" initial={item.priceSource === "receipt" ? (item.priceUrl ?? "") : ""} source="upload" />
        </div>
        <button name="do" value="typed" disabled={pending} className={`${subtleButtonClass} mt-3`}>Save this price</button>
      </form>
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
    </div>
  );
}

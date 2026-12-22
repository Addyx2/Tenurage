"use client";

import { Check, ExternalLink, Search, Sparkles } from "lucide-react";
import { useActionState, useEffect, useState } from "react";

import { DocumentField } from "@/components/files/DocumentField";
import { aiButtonClass, Badge, buttonClass, inputClass, labelClass, subtleButtonClass } from "@/components/ui";
import type { FormState } from "@/lib/form-state";
import { poundsLabel } from "@/lib/pounds";
import { CATEGORIES, CONDITIONS, priceSource } from "@/lib/walkthroughs/rules";

import { confirmItemsAction, deleteItemAction, priceAction, recogniseAction, saveItemAction, type PriceState } from "../actions";

export interface ItemRow {
  id: string;
  roomId: string;
  name: string;
  category: string;
  brand: string;
  model: string;
  condition: string;
  quantity: number;
  status: string;
  photo: string | null;
  box: [number, number, number, number] | null;
  pricePence: number | null;
  priceSource: string | null;
  priceUrl: string | null;
  priceTitle: string | null;
  priceShop: string | null;
  /** The day it was seen, in words. */
  priceSeen: string | null;
}
type Room = { id: string; name: string };

/** The part of the photo that shows the item, with a little round it. */
function Picture({ item }: { item: ItemRow }) {
  if (!item.photo) return <span className="block h-16 w-16 shrink-0 rounded-xl bg-slate-100" aria-hidden="true" />;
  const [x, y, w, h] = item.box ?? [0, 0, 1000, 1000];
  const side = Math.min(1000, Math.max(w, h * 1.33) * 1.25, 1000);
  const left = Math.max(0, Math.min(1000 - side, x + w / 2 - side / 2));
  const top = Math.max(0, Math.min(1000 - side * 0.75, y + h / 2 - (side * 0.75) / 2));
  return (
    <a href={item.photo} target="_blank" rel="noreferrer" aria-label={`Photo of ${item.name}`} className="relative block h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-slate-100">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={item.photo} alt="" loading="lazy" className="absolute max-w-none" style={{ width: `${100_000 / side}%`, left: `${(-left / side) * 100}%`, top: `${(-top / (side * 0.75)) * 100}%` }} />
    </a>
  );
}

export function Items({ walkthroughId, rooms, items, open, canName, canSearch }: { walkthroughId: string; rooms: Room[]; items: ItemRow[]; open: boolean; canName: boolean; canSearch: boolean }) {
  const suggested = items.filter((i) => i.status === "SUGGESTED").length;
  return (
    <div>
      {open && suggested ? (
        <form action={confirmItemsAction} className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ai-50 px-4 py-3 text-sm text-ai-700">
          <input type="hidden" name="walkthroughId" value={walkthroughId} />
          <span>Swarmp named {suggested === 1 ? "1 item" : `${suggested} items`}. Check {suggested === 1 ? "it's" : "they're"} right.</span>
          <button className={`${subtleButtonClass} py-1.5`}>Confirm all</button>
        </form>
      ) : null}
      {rooms.map((r) => {
        const here = items.filter((i) => i.roomId === r.id);
        if (!here.length && !open) return null;
        return (
          <section key={r.id} aria-label={r.name} className="mt-6 first:mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold">{r.name} <span className="tabular text-[13px] font-normal text-slate-500">{here.length}</span></h3>
              {open && canName ? <NameThings walkthroughId={walkthroughId} room={r} again={here.length > 0} /> : null}
            </div>
            <ul className="mt-2">
              {here.map((i) => <Row key={i.id} item={i} walkthroughId={walkthroughId} rooms={rooms} open={open} canSearch={canSearch} />)}
              {!here.length ? <li className="border-t border-slate-200 py-3 text-sm text-slate-500">Nothing recorded yet.</li> : null}
            </ul>
          </section>
        );
      })}
      {open && rooms.length ? (
        <details className="mt-5 border-t border-slate-200 pt-4">
          <summary className="w-fit cursor-pointer text-sm font-medium">Add an item yourself</summary>
          <div className="mt-4"><ItemForm walkthroughId={walkthroughId} rooms={rooms} /></div>
        </details>
      ) : null}
    </div>
  );
}

function NameThings({ walkthroughId, room, again }: { walkthroughId: string; room: Room; again: boolean }) {
  const [state, action, pending] = useActionState(recogniseAction, {} as FormState & { found?: number });
  return (
    <form action={action} className="flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="walkthroughId" value={walkthroughId} /><input type="hidden" name="roomId" value={room.id} />
      <button disabled={pending} className={`${aiButtonClass} py-1.5`}><Sparkles className="h-4 w-4" aria-hidden="true" /> {pending ? "Looking through the photos…" : again ? "Look again" : "Name what's here"}</button>
      {state.error ? <p role="alert" className="w-full text-right text-sm text-red-700">{state.error}</p> : state.found === 0 ? <p role="status" className="w-full text-right text-sm text-slate-500">Swarmp found nothing to add.</p> : null}
    </form>
  );
}

function Row({ item: i, walkthroughId, rooms, open, canSearch }: { item: ItemRow; walkthroughId: string; rooms: Room[]; open: boolean; canSearch: boolean }) {
  const [editing, setEditing] = useState<"" | "details" | "price">("");
  const source = priceSource(i.priceSource);
  const about = [[i.brand, i.model].filter(Boolean).join(" "), i.condition].filter(Boolean).join(". ");
  const toggle = (what: "details" | "price") => setEditing(editing === what ? "" : what);
  const small = "text-xs text-slate-500 hover:text-slate-900";
  return (
    <li className="border-t border-slate-200 py-3">
      <div className="flex gap-3">
        <Picture item={i} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="break-words text-sm font-medium">{i.quantity > 1 ? `${i.quantity} × ` : ""}{i.name}</p>
            <p className="tabular text-sm font-semibold">{i.pricePence !== null ? poundsLabel(i.pricePence * i.quantity) : <span className="font-normal text-slate-500">No price</span>}</p>
          </div>
          {about ? <p className="break-words text-sm text-slate-500">{about}</p> : null}
          {source ? (
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <Badge tone={source.checked ? "green" : i.priceSource === "receipt" ? "blue" : "neutral"}>{source.label}</Badge>
              {i.priceUrl ? <a href={i.priceUrl} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 underline hover:text-slate-900">{i.priceSource === "receipt" ? "Open it" : `${i.priceShop}, ${i.priceSeen}`} <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" /></a> : null}
              {i.quantity > 1 && i.pricePence !== null ? <span className="tabular">{poundsLabel(i.pricePence)} each</span> : null}
            </p>
          ) : null}
          {source?.checked && i.priceTitle ? <p className="mt-1 break-words text-xs text-slate-500">Priced as &ldquo;{i.priceTitle}&rdquo;</p> : null}
          {open ? (
            <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
              {i.status === "SUGGESTED" ? <form action={confirmItemsAction}><input type="hidden" name="walkthroughId" value={walkthroughId} /><input type="hidden" name="itemId" value={i.id} /><button className="inline-flex items-center gap-1 text-xs font-medium text-ai-700 hover:underline"><Check className="h-3.5 w-3.5" aria-hidden="true" /> Confirm</button></form> : null}
              <button type="button" aria-expanded={editing === "price"} onClick={() => toggle("price")} className={small}>{i.pricePence === null ? "Find its price" : "Change price"}</button>
              <button type="button" aria-expanded={editing === "details"} onClick={() => toggle("details")} className={small}>Edit</button>
              <form action={deleteItemAction}><input type="hidden" name="walkthroughId" value={walkthroughId} /><input type="hidden" name="itemId" value={i.id} /><button className="text-xs text-slate-500 hover:text-red-600">Remove</button></form>
            </div>
          ) : null}
        </div>
      </div>
      {editing === "details" ? <div className="mt-3 rounded-xl bg-slate-50 p-4"><ItemForm walkthroughId={walkthroughId} rooms={rooms} item={i} done={() => setEditing("")} /></div> : null}
      {editing === "price" ? <div className="mt-3 rounded-xl bg-slate-50 p-4"><PriceForm item={i} canSearch={canSearch} done={() => setEditing("")} /></div> : null}
    </li>
  );
}

function ItemForm({ walkthroughId, rooms, item, done }: { walkthroughId: string; rooms: Room[]; item?: ItemRow; done?: () => void }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveItemAction, {});
  const saved = !!state.attempt && !state.error;
  useEffect(() => { if (saved) done?.(); }, [saved, done]);
  const v = (name: keyof ItemRow, otherwise = "") => state.values?.[name] ?? String(item?.[name] ?? otherwise);
  const at = (name: string) => `${item?.id ?? "new"}-${name}`;
  return (
    <form action={action} key={state.attempt} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="walkthroughId" value={walkthroughId} />
      {item ? <input type="hidden" name="itemId" value={item.id} /> : null}
      <div className="sm:col-span-2"><label className={labelClass} htmlFor={at("name")}>Name</label><input id={at("name")} name="name" required maxLength={120} defaultValue={v("name")} placeholder="Two-seater grey sofa" className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor={at("room")}>Room</label><select id={at("room")} name="roomId" defaultValue={v("roomId", rooms[0]?.id)} className={`mt-1 ${inputClass}`}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      <div><label className={labelClass} htmlFor={at("category")}>Kind</label><select id={at("category")} name="category" defaultValue={v("category", "furniture")} className={`mt-1 ${inputClass}`}>{Object.entries(CATEGORIES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></div>
      <div><label className={labelClass} htmlFor={at("brand")}>Make (optional)</label><input id={at("brand")} name="brand" maxLength={80} defaultValue={v("brand")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor={at("model")}>Model (optional)</label><input id={at("model")} name="model" maxLength={80} defaultValue={v("model")} className={`mt-1 ${inputClass}`} /></div>
      <div><label className={labelClass} htmlFor={at("condition")}>Condition (optional)</label><input id={at("condition")} name="condition" list={at("conditions")} maxLength={300} defaultValue={v("condition")} placeholder="Good, small mark on one arm" className={`mt-1 ${inputClass}`} /><datalist id={at("conditions")}>{CONDITIONS.map((c) => <option key={c} value={c} />)}</datalist></div>
      <div><label className={labelClass} htmlFor={at("quantity")}>How many</label><input id={at("quantity")} name="quantity" type="number" min={1} max={500} defaultValue={v("quantity", "1")} className={`mt-1 ${inputClass}`} /></div>
      {state.error ? <p role="alert" className="text-sm text-red-700 sm:col-span-2">{state.error}</p> : null}
      <div className="sm:col-span-2"><button disabled={pending} className={buttonClass}>{pending ? "Saving…" : item ? "Save" : "Add the item"}</button></div>
    </form>
  );
}

function PriceForm({ item, canSearch, done }: { item: ItemRow; canSearch: boolean; done: () => void }) {
  const [state, action, pending] = useActionState<PriceState, FormData>(priceAction, {});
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

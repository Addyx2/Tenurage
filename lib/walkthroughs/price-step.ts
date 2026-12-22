import { failed, type FormState } from "@/lib/form-state";
import { PRICE_SEARCH } from "@/lib/plans/rates";
import { spend, spent, type SpentOn } from "@/lib/plans/usage";

import { openPrice, priceFromShop, sealPrice, searchPrices, searchReady, type FoundPrice } from "./prices";

// One press in the price form (components/PriceForm.tsx), for a walkthrough's
// items and for assets.

export interface PriceState extends FormState {
  saved?: boolean;
  choices?: { token: string; title: string; shop: string; pence: number; url: string }[];
}
type Did = { ok: true; id: string } | { ok: false; error: string };

export async function priceStep(agencyId: string, on: SpentOn, prev: PriceState, v: Record<string, string>, set: { found: (itemId: string, p: FoundPrice) => Promise<Did>; typed: (itemId: string, v: { price: string; receipt: string }) => Promise<Did> }): Promise<{ state: PriceState; savedOn?: string }> {
  const itemId = v.itemId ?? "";
  const attempt = (prev.attempt ?? 0) + 1;
  const no = (error: string) => ({ state: failed(prev, v, error) });
  let r: Did;
  if (v.do === "search") {
    const out = await spent(agencyId);
    if (out) return no(out);
    const found = await searchPrices(v.query ?? "");
    if (searchReady()) await spend(agencyId, on, PRICE_SEARCH);
    if (!found.ok) return no(found.error);
    return { state: { values: v, attempt, choices: found.prices.map((p) => ({ token: sealPrice(p, itemId), title: p.title, shop: p.shop, pence: p.pence, url: p.url })) } };
  }
  if (v.do === "shop") {
    const found = await priceFromShop(v.address ?? "");
    if (!found.ok) return no(found.error);
    r = await set.found(itemId, found.price);
  } else if (v.do?.startsWith("choose:")) {
    const price = openPrice(v.do.slice(7), itemId);
    if (!price) return no("Those prices are over an hour old. Search again.");
    r = await set.found(itemId, price);
  } else r = await set.typed(itemId, { price: v.price ?? "", receipt: v.link ?? "" });
  return r.ok ? { state: { attempt, saved: true }, savedOn: r.id } : no(r.error);
}

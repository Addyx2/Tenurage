import { createHmac, timingSafeEqual } from "node:crypto";

import { getSecret } from "@/lib/auth";

import { readShopPage } from "./shop-page";

// Prices Tenurage has seen for itself. They're what the thing costs new today,
// not what a used one is worth.

export interface FoundPrice {
  source: "shop" | "search";
  title: string;
  shop: string;
  pence: number;
  url: string;
  /** When it was seen. */
  at: number;
}

export async function priceFromShop(address: string): Promise<{ ok: true; price: FoundPrice } | { ok: false; error: string }> {
  const r = await readShopPage(address);
  return r.ok ? { ok: true, price: { ...r.price, source: "shop", at: Date.now() } } : r;
}

/** Google Shopping, through SerpApi, when the deployment has a key. */
export const searchReady = () => !!process.env.SERPAPI_KEY;

export async function searchPrices(query: string): Promise<{ ok: true; prices: FoundPrice[] } | { ok: false; error: string }> {
  if (!searchReady()) return { ok: false, error: "Price search isn't set up yet. Paste a shop's page instead." };
  const url = `${process.env.SERPAPI_URL || "https://serpapi.com"}/search.json?${new URLSearchParams({ engine: "google_shopping", q: query.slice(0, 200), gl: "uk", hl: "en", api_key: process.env.SERPAPI_KEY! })}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`It answered ${r.status}`);
    const data = (await r.json()) as { shopping_results?: { title?: string; source?: string; product_link?: string; price?: string; extracted_price?: number }[] };
    const at = Date.now();
    const prices = (data.shopping_results ?? []).flatMap((x): FoundPrice[] =>
      x.title && x.source && x.price?.includes("£") && typeof x.extracted_price === "number" && x.extracted_price > 0 && x.product_link?.startsWith("https://")
        ? [{ source: "search", title: x.title, shop: x.source, pence: Math.round(x.extracted_price * 100), url: x.product_link, at }]
        : [],
    );
    return prices.length ? { ok: true, prices: prices.slice(0, 6) } : { ok: false, error: "Nothing came up. Add the make or model and try again, or paste a shop's page." };
  } catch (error) {
    // Never the address: it has the key in it.
    console.error("price search:", String(error).replace(/api_key=[^&\s]+/g, "api_key=…").slice(0, 200));
    return { ok: false, error: "The price search didn't answer. Try again, or paste a shop's page." };
  }
}

export interface WebResult {
  title: string;
  url: string;
  says: string;
}
/** Google, through SerpApi, for what's written about a product. Empty when nothing came up, null when it couldn't be asked. */
export async function searchWeb(query: string): Promise<WebResult[] | null> {
  if (!searchReady()) return null;
  try {
    const r = await fetch(`${process.env.SERPAPI_URL || "https://serpapi.com"}/search.json?${new URLSearchParams({ engine: "google", q: query.slice(0, 200), gl: "uk", hl: "en", api_key: process.env.SERPAPI_KEY! })}`, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`It answered ${r.status}`);
    const data = (await r.json()) as { organic_results?: { title?: string; link?: string; snippet?: string }[] };
    return (data.organic_results ?? []).flatMap((x) => (x.title && x.link?.startsWith("https://") ? [{ title: x.title, url: x.link, says: x.snippet ?? "" }] : [])).slice(0, 8);
  } catch (error) {
    console.error("web search:", String(error).replace(/api_key=[^&\s]+/g, "api_key=…").slice(0, 200));
    return null;
  }
}

// The choices go to the browser and one comes back, so each is signed: a price
// can't be changed on the way and still say it was checked.

const HOUR = 3_600_000;
const sign = (body: string, itemId: string) => createHmac("sha256", getSecret()).update(`walkthrough-price\n${itemId}\n${body}`).digest("base64url");
export function sealPrice(p: FoundPrice, itemId: string): string {
  const body = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${body}.${sign(body, itemId)}`;
}
export function openPrice(token: string, itemId: string, now = Date.now()): FoundPrice | null {
  const [body = "", given = ""] = token.split(".");
  const a = Buffer.from(given);
  const b = Buffer.from(sign(body, itemId));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const p = JSON.parse(Buffer.from(body, "base64url").toString()) as FoundPrice;
  return now - p.at < HOUR ? p : null;
}

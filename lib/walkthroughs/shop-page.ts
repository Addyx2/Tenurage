import { lookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

// Reads the price from a shop's own page. Shops write it into the page for
// search engines (schema.org), so nothing is guessed from the words on it.
// Someone in an agency gives the address, so it can only reach the public web.

const inside = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) inside.addSubnet(net, bits, "ipv4");

/** Only plain public addresses. For IPv6 that's 2000::/3, less the ranges that carry an IPv4 address inside. */
export function isPublic(ip: string): boolean {
  if (isIP(ip) === 4) return !inside.check(ip, "ipv4");
  return isIP(ip) === 6 && /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2002|2001:0{0,4}):/i.test(ip) && !/^2001::/i.test(ip);
}

/** Checked as it connects, so a name can't point somewhere else in between. */
const publicOnly: LookupFunction = (host, options, done) =>
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, "", 0);
    if (!found.length || !found.every((f) => isPublic(f.address))) return done(Object.assign(new Error("Not a public address"), { code: "ENOTPUBLIC" }), "", 0);
    if (options.all) return (done as unknown as (e: null, a: typeof found) => void)(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });

const MOST = 4 * 1024 * 1024;
type Got = { status: number; location?: string; html: string };
function get(url: URL): Promise<Got> {
  return new Promise((resolve, reject) => {
    const req = request(url, { lookup: publicOnly, timeout: 8000, signal: AbortSignal.timeout(12_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; TenurageBot/1.0)", Accept: "text/html", "Accept-Language": "en-GB", "Accept-Encoding": "identity" } }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const end = () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, html: Buffer.concat(chunks).toString("utf8") });
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MOST) { end(); res.destroy(); } else chunks.push(c);
      });
      res.on("end", end);
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Too slow")));
    req.on("error", reject);
    req.end();
  });
}

export interface ShopPrice {
  title: string;
  shop: string;
  pence: number;
  url: string;
}
export type ShopAnswer = { ok: true; price: ShopPrice } | { ok: false; error: string };

export function shopAddress(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && !u.username && !u.password && (!u.port || u.port === "443") && u.hostname.includes(".") && !isIP(u.hostname.replace(/^\[|\]$/g, "")) ? u : null;
  } catch {
    return null;
  }
}

type Opened = { page: Got; url: URL } | "moved" | null;
/** Opens a page, following it if it has moved. "moved" when that leads somewhere it can't go, null when it goes round in circles. */
async function open(url: URL, fetchPage: (url: URL) => Promise<Got>): Promise<Opened> {
  for (let hop = 0; hop < 4; hop++) {
    const page = await fetchPage(url);
    if (!(page.status >= 300 && page.status < 400 && page.location)) return { page, url };
    const next = shopAddress(new URL(page.location, url).toString());
    if (!next) return "moved";
    url = next;
  }
  return null;
}

export async function readShopPage(raw: string, fetchPage: (url: URL) => Promise<Got> = get): Promise<ShopAnswer> {
  const start = shopAddress(raw);
  if (!start) return { ok: false, error: "Paste the full address of the product's page, starting with https://." };
  const BLOCKED = "The shop wouldn't let Tenurage read that page. Try another shop's page, or type the price below.";
  try {
    const got = await open(start, fetchPage);
    if (!got || got === "moved") return { ok: false, error: BLOCKED };
    const { page, url } = got;
    if (page.status !== 200) return { ok: false, error: page.status === 404 ? "That page isn't there any more." : BLOCKED };
    const found = priceIn(page.html);
    if (!found) return { ok: false, error: "There's no price in pounds on that page that Tenurage can be sure of. Check it's the page for one product, or type the price below." };
    return { ok: true, price: { ...found, url: url.toString(), shop: found.shop || url.hostname.replace(/^www\./, "") } };
  } catch (error) {
    console.warn("shop page:", start.hostname, String(error).slice(0, 200));
  }
  return { ok: false, error: BLOCKED };
}

/** The words on a public page, without its menus and scripts, or null when it can't be read. */
export async function readWords(raw: string, fetchPage: (url: URL) => Promise<Got> = get): Promise<string | null> {
  const start = shopAddress(raw);
  if (!start) return null;
  try {
    const got = await open(start, fetchPage);
    if (!got || got === "moved" || got.page.status !== 200) return null;
    return text(got.page.html.replace(/<(script|style|nav|header|footer|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).slice(0, 12_000) || null;
  } catch {
    return null;
  }
}

type Json = Record<string, unknown>;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const isType = (o: Json, type: string) => list(o["@type"]).some((t) => String(t).replace(/^https?:\/\/schema\.org\//, "") === type);
const text = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&pound;/g, "£").replace(/\s+/g, " ").trim();
const pence = (v: unknown): number | null => {
  const s = String(v ?? "").replace(/[£,\s]/g, "");
  return /^\d{1,6}(\.\d{1,4})?$/.test(s) && Number(s) > 0 ? Math.round(Number(s) * 100) : null;
};

/** The one product a page is for, with its price in pounds, or null if that isn't clear. */
export function priceIn(html: string): { title: string; pence: number; shop: string } | null {
  const shop = text(meta(html, "og:site_name"));
  const products: Json[] = [];
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1]!.trim());
    } catch {
      continue;
    }
    // The page's own product, not the ones it recommends.
    for (const top of list(data).flatMap((d) => [d, ...list(obj(d)?.["@graph"]), obj(d)?.mainEntity])) {
      const o = obj(top);
      if (o && (isType(o, "Product") || isType(o, "ProductGroup"))) products.push(o);
    }
  }
  const priced = products.flatMap((p) => {
    const offers = [...list(p.offers), ...list(p.hasVariant).flatMap((v) => list(obj(v)?.offers))].map(obj).filter((o): o is Json => !!o);
    const prices = offers.flatMap((o) => {
      const specs = list(o.priceSpecification).map(obj).filter((s): s is Json => !!s);
      return [o, ...specs].flatMap((x) => {
        const n = pence(x.price ?? x.lowPrice);
        return n && String(x.priceCurrency ?? o.priceCurrency).toUpperCase() === "GBP" ? [n] : [];
      }).slice(0, 1);
    });
    return prices.length ? [{ title: text(p.name), prices: [...new Set(prices)] }] : [];
  });
  // Several products, or sizes at different prices: it isn't clear which is meant.
  if (priced.length) return priced.length === 1 && priced[0]!.prices.length === 1 && priced[0]!.title ? { title: priced[0]!.title, pence: priced[0]!.prices[0]!, shop } : null;
  const amount = pence(meta(html, "product:price:amount") ?? meta(html, "og:price:amount"));
  const currency = meta(html, "product:price:currency") ?? meta(html, "og:price:currency");
  const title = text(meta(html, "og:title"));
  return amount && currency?.toUpperCase() === "GBP" && title ? { title, pence: amount, shop } : null;
}

function meta(html: string, name: string): string | null {
  for (const m of html.matchAll(/<meta\s[^>]*>/gi)) {
    const at = (k: string) => new RegExp(`\\s${k}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(m[0]);
    const key = at("property") ?? at("name");
    if ((key?.[2] ?? key?.[3]) === name) {
      const c = at("content");
      return c?.[2] ?? c?.[3] ?? null;
    }
  }
  return null;
}

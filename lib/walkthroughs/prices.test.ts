import assert from "node:assert/strict";
import { test } from "node:test";

import { openPrice, sealPrice, type FoundPrice } from "./prices";
import { apart, checksOn, newPlan, planShots, softwareCamera, totals } from "./rules";
import { isPublic, priceIn, readShopPage, shopAddress } from "./shop-page";

const page = (data: unknown, extra = "") => `<html><head><meta property="og:site_name" content="Argos &amp; Co">${extra}<script type="application/ld+json">${JSON.stringify(data)}</script></head></html>`;
const sofa = { "@context": "https://schema.org", "@type": "Product", name: "Grey 2 Seater Sofa", offers: { "@type": "Offer", price: "349.99", priceCurrency: "GBP" } };

test("reads the price a shop puts in its page", () => {
  assert.deepEqual(priceIn(page(sofa)), { title: "Grey 2 Seater Sofa", pence: 34999, shop: "Argos & Co" });
  assert.equal(priceIn(page({ "@graph": [{ "@type": "BreadcrumbList" }, sofa] }))?.pence, 34999);
  assert.equal(priceIn(page({ ...sofa, offers: [{ priceSpecification: { price: 1200, priceCurrency: "GBP" } }] }))?.pence, 120000);
  assert.deepEqual(priceIn(`<meta content="Kettle" property="og:title"><meta property="product:price:amount" content="24.50"/><meta property="product:price:currency" content="GBP"/>`), { title: "Kettle", pence: 2450, shop: "" });
});

test("gives no price rather than one it isn't sure of", () => {
  assert.equal(priceIn(page({ ...sofa, offers: { price: "349.99", priceCurrency: "USD" } })), null, "dollars");
  assert.equal(priceIn(page({ ...sofa, offers: [{ price: "349.99", priceCurrency: "GBP" }, { price: "499.99", priceCurrency: "GBP" }] })), null, "two sizes");
  assert.equal(priceIn(page([sofa, { ...sofa, name: "Another sofa" }])), null, "a list of products");
  assert.equal(priceIn("<p>Only £349.99!</p>"), null, "words on the page");
  assert.equal(priceIn('<script type="application/ld+json">{oops</script>'), null);
});

test("only opens public https pages, wherever it's sent on to", async () => {
  for (const bad of ["http://argos.co.uk/x", "https://localhost/x", "https://127.0.0.1/x", "https://[::1]/x", "https://a:b@argos.co.uk/", "https://argos.co.uk:8080/", "file:///etc/passwd", "sofa"]) assert.equal(shopAddress(bad), null, bad);
  for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "192.168.1.1", "172.20.0.1", "100.64.0.1", "0.0.0.0", "::1", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "64:ff9b::a00:1", "2002:a00:1::", "2001:0:1::", "2001::1"]) assert.equal(isPublic(ip), false, ip);
  for (const ip of ["93.184.216.34", "2606:4700::1111", "2a00:1450:4009::200e"]) assert.equal(isPublic(ip), true, ip);
  const asked: string[] = [];
  const to = (location: string) => readShopPage("https://shop.example/a", async (u) => { asked.push(u.href); return u.pathname === "/a" ? { status: 302, location, html: "" } : { status: 200, html: page(sofa) }; });
  assert.equal((await to("https://127.0.0.1/admin")).ok, false);
  assert.deepEqual(asked, ["https://shop.example/a"]);
  const moved = await to("/b");
  assert.ok(moved.ok && moved.price.url === "https://shop.example/b");
  // For real: a name that points inside is refused as it connects.
  assert.equal((await readShopPage("https://localhost.localdomain/")).ok, false);
});

test("a found price can't be changed, kept for later or used on something else", () => {
  const p: FoundPrice = { source: "search", title: "Sofa", shop: "Argos", pence: 34999, url: "https://argos.co.uk/1", at: Date.now() };
  const token = sealPrice(p, "item1");
  assert.deepEqual(openPrice(token, "item1"), p);
  assert.equal(openPrice(token, "item2"), null);
  assert.equal(openPrice(`${Buffer.from(JSON.stringify({ ...p, pence: 1 })).toString("base64url")}.${token.split(".")[1]}`, "item1"), null);
  assert.equal(openPrice(token, "item1", p.at + 2 * 3_600_000), null);
  assert.equal(openPrice("", "item1"), null);
});

test("each room is asked for differently, and the looks back are apart", () => {
  const plans = Array.from({ length: 40 }, () => newPlan());
  assert.ok(new Set(plans.map((p) => p.checks.join())).size > 30);
  assert.deepEqual([...new Set(plans.map((p) => p.turn))].sort(), ["left", "right"]);
  for (const p of plans) {
    const [a, b] = planShots(p).filter((s) => s.check);
    assert.ok(apart(a!, b!) >= 89);
  }
  assert.ok(softwareCamera("OBS Virtual Camera"));
  assert.ok(!softwareCamera("camera2 0, facing back"));
});

test("says what's known about how photos were taken, and what isn't", () => {
  const at = new Date();
  const photo = { shot: 0, takenAt: at, receivedAt: at, matchedAt: at, lat: 51.4672, lng: -2.5988, accuracy: 12, doubt: null };
  const home = { lat: 51.4675, lng: -2.599 };
  assert.deepEqual(checksOn([photo], home).map((c) => c.ok), [true, true, true]);
  assert.equal(checksOn([{ ...photo, lat: 51.5, lng: -0.12 }], home)[2]!.ok, false, "in London");
  assert.equal(checksOn([{ ...photo, lat: null, lng: null }], home)[2]!.ok, null);
  assert.equal(checksOn([photo], { lat: null, lng: null })[2]!.ok, null);
  assert.equal(checksOn([{ ...photo, takenAt: new Date(at.getTime() - 3_600_000) }], home)[1]!.ok, false);
  assert.equal(checksOn([{ ...photo, doubt: "It's a screen" }], home)[3]!.ok, false);
});

test("adds up what's checked apart from what isn't", () => {
  assert.deepEqual(totals([{ quantity: 4, pricePence: 5000, priceSource: "shop" }, { quantity: 1, pricePence: 1000, priceSource: "typed" }, { quantity: 1, pricePence: 700, priceSource: "receipt" }, { quantity: 1, pricePence: null, priceSource: null }]), { all: 21700, checked: 20000, receipts: 700, unpriced: 1 });
});

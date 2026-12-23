import type { Metadata } from "next";
import { headers } from "next/headers";

import { PropertyAssets } from "@/components/landing/PropertyAssets";
import { siteFor } from "@/lib/hosts";

const title = "Property Asset Management · Tenurage";
const description = "Know every home down to the boiler: what's in each one, what it's worth, who lives there and what needs doing. For UK estate and letting agencies.";
export const metadata: Metadata = {
  metadataBase: new URL("https://www.tenurage.com"),
  title: { absolute: title },
  description,
  openGraph: { title, description, url: "/property-asset-management", siteName: "Tenurage", locale: "en_GB", type: "website", images: [{ url: "/landing/share.jpg", width: 1200, height: 630, alt: "A home seen from above with its roof off" }] },
  twitter: { card: "summary_large_image" },
};
export const dynamic = "force-dynamic";

export default async function PropertyAssetManagementPage() {
  const h = await headers();
  const site = siteFor(h.get("x-forwarded-host") ?? h.get("host"), process.env.APP_URL);
  return <PropertyAssets app={site === "marketing" ? process.env.APP_URL!.replace(/\/+$/, "") : ""} />;
}

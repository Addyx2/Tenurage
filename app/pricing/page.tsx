import { headers } from "next/headers";

import { Pricing } from "@/components/plans/Pricing";
import { siteFor } from "@/lib/hosts";

export const metadata = { title: "Pricing", description: "Cornerstone plans for UK landlords and letting and estate agencies, from £49 a month." };
export const dynamic = "force-dynamic";

/** On tenurage.com and in the app alike, so Billing can point to it. */
export default async function PricingPage() {
  const h = await headers();
  const site = siteFor(h.get("x-forwarded-host") ?? h.get("host"), process.env.APP_URL);
  return <Pricing app={site === "marketing" ? process.env.APP_URL!.replace(/\/+$/, "") : ""} />;
}

import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { Landing } from "@/components/Landing";
import { getSessionUser } from "@/lib/auth";
import { siteFor } from "@/lib/hosts";

const title = "Tenurage: know every home down to the boiler";
const description = "Where UK estate and letting agencies run their homes: what's in each one, what it's worth, who lives there and what needs doing.";
export const metadata: Metadata = {
  metadataBase: new URL("https://www.tenurage.com"),
  title: { absolute: title },
  description,
  openGraph: { title, description, url: "/", siteName: "Tenurage", locale: "en_GB", type: "website", images: [{ url: "/landing/share.jpg", width: 1200, height: 630, alt: "A home seen from above with its roof off" }] },
  twitter: { card: "summary_large_image" },
};

export const dynamic = "force-dynamic";

/** tenurage.com shows the landing page; app.tenurage.com goes straight into the product. */
export default async function Home() {
  const h = await headers();
  const site = siteFor(h.get("x-forwarded-host") ?? h.get("host"), process.env.APP_URL);
  if (site === "app") redirect((await getSessionUser()) ? "/today" : "/login");
  return <Landing app={site === "marketing" ? process.env.APP_URL!.replace(/\/+$/, "") : ""} />;
}

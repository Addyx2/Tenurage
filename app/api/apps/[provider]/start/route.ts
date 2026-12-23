import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { appReady, startSignIn } from "@/lib/apps/oauth";
import { isAppProvider } from "@/lib/apps/types";
import { getSessionUser } from "@/lib/auth";
import { CONNECT_COOKIE } from "@/lib/constants";
import { NOT_IN_DEMO } from "@/lib/demo/is";
import { seal } from "@/lib/integrations/crypto";
import { absoluteUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

/** Sends someone to Google or Microsoft to connect their own account. A form posts here, so another site can't start it. */
export async function POST(_request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(await absoluteUrl("/login"), 303);
  if (user.agency.demoForId) return NextResponse.redirect(await absoluteUrl(`/integrations?error=${encodeURIComponent(NOT_IN_DEMO)}`), 303);
  if (!isAppProvider(provider) || !appReady(provider)) return NextResponse.redirect(await absoluteUrl("/integrations"), 303);
  const { url, pending } = startSignIn(provider, user.id, await absoluteUrl(`/api/apps/${provider}/callback`));
  (await cookies()).set(CONNECT_COOKIE, seal(pending), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/apps", maxAge: 600 });
  return NextResponse.redirect(url, 303);
}

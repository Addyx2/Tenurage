import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { finishSignIn, setupOf, type Pending } from "@/lib/apps/oauth";
import { saveAccount } from "@/lib/apps/store";
import { AppError, isAppProvider } from "@/lib/apps/types";
import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { CONNECT_COOKIE } from "@/lib/constants";
import { unseal } from "@/lib/integrations/crypto";
import { absoluteUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

/** Back from Google or Microsoft. Only finishes a sign-in this person started in this browser. */
export async function GET(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const back = async (q: Record<string, string>) => NextResponse.redirect(await absoluteUrl(`/integrations?${new URLSearchParams(q)}`));
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(await absoluteUrl("/login"));
  if (!isAppProvider(provider)) return back({});
  const jar = await cookies();
  const pending = unseal<Pending>(jar.get(CONNECT_COOKIE)?.value);
  jar.delete({ name: CONNECT_COOKIE, path: "/api/apps" });
  const q = new URL(request.url).searchParams;
  const { name } = setupOf(provider);
  if (!pending || pending.provider !== provider || pending.userId !== user.id || pending.state !== q.get("state") || pending.until < Date.now()) return back({ error: `That ${name} sign-in ran out. Start it again.` });
  const code = q.get("code");
  if (!code) return back({ error: q.get("error") === "access_denied" ? `${name} wasn't connected.` : `${name} didn't connect. If your organisation manages your account, its admin may have to allow Tenurage first.` });
  try {
    const email = await saveAccount(user, provider, await finishSignIn(pending, code));
    await recordAudit(user, { action: "app.connect", summary: `Connected their ${name} account ${email}` });
    return back({ connected: name });
  } catch (error) {
    if (!(error instanceof AppError)) console.error(JSON.stringify({ event: "app_connect_failed", provider, error: String(error).slice(0, 300) }));
    return back({ error: error instanceof AppError ? error.message : `${name} didn't connect. Try again.` });
  }
}

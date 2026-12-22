import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

// Uptime probe: 200 when the app can reach Postgres and sign people in, 503 otherwise.
export async function GET() {
  const started = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    // Without it the pages load but nobody can sign in.
    if ((process.env.AUTH_SECRET ?? "").length < 16) return Response.json({ status: "degraded", db: "ok", signIn: "not set up" }, { status: 503, headers: { "Cache-Control": "no-store" } });
    return Response.json({ status: "ok", db: "ok", latencyMs: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "degraded", db: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

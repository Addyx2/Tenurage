import { schedulePdf } from "@/lib/assets/schedule";
import { recordAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";

export const maxDuration = 60;

/** What's in a property, as a PDF to send on. */
export async function GET(request: Request) {
  const user = await requireUser();
  const id = new URL(request.url).searchParams.get("property") ?? "";
  const made = await schedulePdf(user.agencyId, id);
  if (!made) return new Response("Not found", { status: 404 });
  await recordAudit(user, { action: "asset.schedule", summary: `Downloaded ${made.name}`, targetType: "property", targetId: id });
  return new Response(Buffer.from(made.bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(made.name)}`, "Cache-Control": "private, no-store" } });
}

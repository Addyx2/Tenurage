import { requireUser } from "@/lib/auth";
import { copyFor } from "@/lib/directory/rights";

/** A copy of everything held about one person, to check and send them. */
export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const user = await requireUser();
  const text = await copyFor(user, (await params).key);
  if (!text) return new Response("Not found", { status: 404 });
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": 'attachment; filename="What we hold.txt"', "Cache-Control": "private, no-store" } });
}

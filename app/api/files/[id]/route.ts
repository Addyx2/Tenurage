import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { cancelUpload, finishUpload, receiveUpload, serveFile } from "@/lib/files/store";

type Props = { params: Promise<{ id: string }> };
const signIn = () => Response.json({ ok: false, error: "Sign in again to use files." }, { status: 401 });

/** The file itself, for people in its agency. `?download=1` saves it instead of opening it. */
export async function GET(request: Request, { params }: Props) {
  const user = await getSessionUser();
  if (!user) return signIn();
  return serveFile(user.agencyId, (await params).id, { download: new URL(request.url).searchParams.has("download"), range: request.headers.get("range") });
}

/** The bytes, in development only: they go straight to Vercel Blob otherwise. */
export async function PUT(request: Request, { params }: Props) {
  const user = await getSessionUser();
  if (!user) return signIn();
  const saved = await receiveUpload(user, (await params).id, new Uint8Array(await request.arrayBuffer()));
  return new Response(null, { status: saved ? 204 : 404 });
}

/** The browser has sent it all. */
export async function POST(_request: Request, { params }: Props) {
  const user = await getSessionUser();
  if (!user) return signIn();
  const done = await finishUpload(user, (await params).id);
  if (done.ok) await recordAudit(user, { action: "docs.upload", summary: `Added ${done.file.name} to Docs`, targetType: "file", targetId: done.file.id });
  return Response.json(done);
}

/** An upload that failed or was cancelled. A finished file is deleted from its page. */
export async function DELETE(_request: Request, { params }: Props) {
  const user = await getSessionUser();
  if (!user) return signIn();
  await cancelUpload(user, (await params).id);
  return new Response(null, { status: 204 });
}

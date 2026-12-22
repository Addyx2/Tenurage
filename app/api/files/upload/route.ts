import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";

import { getSessionUser } from "@/lib/auth";
import { uploadRules } from "@/lib/files/store";

/** Lets the browser send a file it has started straight to Vercel Blob. */
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in again to upload files." }, { status: 401 });
  try {
    const answer = await handleUpload({
      request,
      body: (await request.json()) as HandleUploadBody,
      onBeforeGenerateToken: async (path) => {
        const rules = await uploadRules(user, path);
        if (!rules) throw new Error("That upload wasn't started, or has finished");
        return rules;
      },
    });
    return Response.json(answer);
  } catch (error) {
    console.error("files: couldn't start an upload", error);
    return Response.json({ error: "The upload couldn't start." }, { status: 400 });
  }
}

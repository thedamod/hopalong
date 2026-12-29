import { currentUser } from "@/lib/auth";
import { listWorkspace } from "@/lib/db/rides";
import { privateHeaders, privateTag, unchanged } from "@/lib/private-response";

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  const workspace = await listWorkspace(user.id);
  if (!workspace) return new Response(null, { status: 403 });
  const body = JSON.stringify(workspace);
  const tag = privateTag(user.id, body);
  return unchanged(request, tag) ?? new Response(body, {
    headers: { ...privateHeaders, "Content-Type": "application/json", ETag: tag },
  });
}

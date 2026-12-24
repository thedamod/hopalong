import { currentUser } from "@/lib/auth";
import { listWorkspace, riderPhone } from "@/lib/db/rides";

export async function GET() {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  if (!(await riderPhone(user.id))) return new Response(null, { status: 403 });
  return Response.json(await listWorkspace(user.id), { headers: { "Cache-Control": "private, no-store" } });
}

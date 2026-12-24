import { getAuth } from "@/lib/auth";

async function handle(request: Request) {
  const auth = getAuth();
  if (!auth) return Response.json({ error: "Google sign-in is unavailable." }, { status: 503 });
  return auth.handler(request);
}

export const GET = handle;
export const POST = handle;

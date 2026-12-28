import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { createMessage, findChat, listChats, listMessages } from "@/lib/db/messages";
import { MESSAGE_LIMIT } from "@/lib/messages";

const input = z.object({
  chat: z.uuid(),
  id: z.uuid(),
  body: z.string().trim().min(1).max(MESSAGE_LIMIT),
});
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });

  const params = new URL(request.url).searchParams;
  const id = params.get("chat");
  const before = params.has("before") ? Number(params.get("before")) : undefined;
  if ((id !== null && !z.uuid().safeParse(id).success) ||
      (before !== undefined && (!id || !Number.isSafeInteger(before) || before < 1 || before > 2147483647))) {
    return new Response(null, { status: 400 });
  }

  const chat = id ? await findChat(user.id, id) : null;
  if (id && !chat) return new Response(null, { status: 404 });
  if (chat && before !== undefined) {
    return Response.json(await listMessages(chat.id, before), { headers: privateHeaders });
  }

  const [inbox, thread] = await Promise.all([listChats(user.id), chat ? listMessages(chat.id) : null]);
  return Response.json({ inbox, thread, active: chat?.active }, { headers: privateHeaders });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });

  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });

  const { chat: connectionId, id, body } = parsed.data;
  const chat = await findChat(user.id, connectionId);
  if (!chat) return new Response(null, { status: 404 });
  if (!chat.active) return new Response(null, { status: 409 });

  const message = await createMessage(connectionId, user.id, id, body);
  return message ? Response.json(message, { headers: privateHeaders }) : new Response(null, { status: 409 });
}

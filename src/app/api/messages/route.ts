import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { createMessage, findChat, listChats, listMessages } from "@/lib/db/messages";
import { privateHeaders, unchanged } from "@/lib/private-response";
import { MESSAGE_LIMIT, missingMessages } from "@/lib/messages";

const input = z.object({
  chat: z.uuid(),
  id: z.uuid(),
  body: z.string().trim().min(1).max(MESSAGE_LIMIT),
});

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

  if (id && before !== undefined) {
    const chat = await findChat(user.id, id);
    if (!chat) return new Response(null, { status: 404 });
    return Response.json(await listMessages(chat.id, before), { headers: privateHeaders });
  }

  const openId = id?.toLowerCase();
  const { inbox, sequences, tag } = await listChats(user.id, openId);
  const chat = inbox.find((item) => item.id === openId);
  if (id && !chat) return new Response(null, { status: 404 });

  const hit = unchanged(request, tag);
  if (hit) return hit;
  const missing = missingMessages(sequences, request.headers.get("X-Message-Window"));
  const thread = chat && missing?.length !== 0 ? await listMessages(chat.id, undefined, missing) : null;
  return Response.json({ inbox, thread, active: chat?.active }, { headers: { ...privateHeaders, ETag: tag } });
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

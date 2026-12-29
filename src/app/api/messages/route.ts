import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { createMessage, listChats, readMessagePage } from "@/lib/db/messages";
import { privateHeaders, unchanged } from "@/lib/private-response";
import { MESSAGE_LIMIT, missingMessages, type ChatFeed } from "@/lib/messages";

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
    const page = await readMessagePage(user.id, id, before);
    return page ? Response.json(page, { headers: privateHeaders }) : new Response(null, { status: 404 });
  }

  const openId = id?.toLowerCase();
  const previous = request.headers.get("If-None-Match");
  const known = request.headers.get("X-Message-Window");
  const polling = Boolean(previous || known);
  const { inbox, index, sequences, tag, inboxPrefix, thread } = await listChats(user.id, openId, polling);
  const chat = inbox[index];
  if (id && !chat) return new Response(null, { status: 404 });

  const hit = unchanged(request, tag);
  if (hit) return hit;
  let update = thread;
  if (chat && polling) {
    const missing = missingMessages(sequences, known);
    if (missing?.length !== 0) {
      update = await readMessagePage(user.id, chat.id, undefined, missing ?? undefined);
      if (!update) return new Response(null, { status: 404 });
      // If out-of-order commits overflow the byte budget, the delta alone
      // isn't a contiguous page. Recover the full latest window instead.
      if (update.hasOlder && missing?.some((seq, i) => seq !== sequences[i])) {
        update = await readMessagePage(user.id, chat.id);
      }
    }
  }
  const data: ChatFeed = chat && previous?.startsWith(inboxPrefix)
    ? { change: { index, chat }, thread: update }
    : { inbox, thread: update };
  return Response.json(data, { headers: { ...privateHeaders, ETag: tag } });
}

export async function POST(request: Request) {
  const [user, raw] = await Promise.all([currentUser(), request.json().catch(() => null)]);
  if (!user) return new Response(null, { status: 401 });
  const parsed = input.safeParse(raw);
  if (!parsed.success) return new Response(null, { status: 400 });

  const { chat, id, body } = parsed.data;
  const result = await createMessage(chat, user.id, id, body);
  return typeof result === "number" ? new Response(null, { status: result }) : Response.json(result, { headers: privateHeaders });
}

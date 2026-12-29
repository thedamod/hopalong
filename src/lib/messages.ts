export const MESSAGE_LIMIT = 2000;
export const RECENT_MESSAGES = 20;
export const HISTORY_MESSAGES = 50;
export const RECENT_BYTES = 4096;
export const HISTORY_BYTES = 12288;

// The database sequence is unique across chats. Only the sender needs the UUID,
// and only while retrying a submission.
export type ChatMessage = { sequence: number; own: boolean; body: string; createdAt: number };
export type MessageReceipt = Pick<ChatMessage, "sequence" | "createdAt">;
export type MessagePage = { messages: ChatMessage[]; hasOlder: boolean };

export type Chat = {
  id: string;
  name: string;
  route: string;
  lastMessage: string | null;
  lastAt: string | null;
  active: boolean;
};

export type ChatFeed = { thread: MessagePage | null } & (
  { inbox: Chat[] } | { change: { index: number; chat: Chat } }
);

export function messageWindow({ messages, hasOlder }: MessagePage) {
  const ids = messages.slice(-RECENT_MESSAGES).map(({ sequence }) => sequence);
  // A short window may still be paginated when messages are large.
  return ids.length ? (hasOlder ? "+" : "") + ids.join(",") : "";
}

// Other chats share the sequence. Keep gaps within the window eligible for
// late commits, but never fetch paginated history in a background poll.
export function missingMessages(sequences: number[], known: string | null) {
  if (!known || known.length > RECENT_MESSAGES * 11 || !/^\+?\d+(,\d+)*$/.test(known)) return null;
  const ids = known.split(",").map(Number);
  const received = new Set(ids);
  const page = sequences.slice(0, RECENT_MESSAGES);
  if (!page.some((sequence) => received.has(sequence))) return null;
  // An outgoing send can overlap the latest page even after a long absence.
  // An unseen extra row inside the held range means the gap exceeds one page.
  const extra = sequences[RECENT_MESSAGES];
  const first = Math.min(...ids);
  if (extra !== undefined && extra > first && !received.has(extra)) return null;
  const oldest = known.startsWith("+") ? first : 0;
  return page.filter((sequence) => sequence >= oldest && !received.has(sequence));
}

export function mergeMessages(previous: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(previous.map((message) => [message.sequence, message]));
  for (const message of incoming) messages.set(message.sequence, message);
  return [...messages.values()].sort((a, b) => a.sequence - b.sequence);
}

// A full replacement page indicates a gap. Keep any local sends acknowledged
// while that page was in flight, and expose older messages via its cursor.
export function updateThread(previous: MessagePage, latest: MessagePage): MessagePage {
  if (!latest.hasOlder) return { ...previous, messages: mergeMessages(previous.messages, latest.messages) };
  const end = latest.messages.at(-1)?.sequence ?? 0;
  const concurrent = previous.messages.filter((message) => message.sequence > end);
  return { hasOlder: true, messages: [...latest.messages, ...concurrent] };
}

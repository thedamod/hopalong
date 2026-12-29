export const MESSAGE_LIMIT = 2000;

export type ChatMessage = { id: string; sequence: number; senderId: string; body: string; createdAt: string };
export type MessagePage = { messages: ChatMessage[]; hasOlder: boolean };

export type Chat = {
  id: string;
  name: string;
  route: string;
  lastMessage: string | null;
  lastAt: string | null;
  active: boolean;
};

export const RECENT_MESSAGES = 20;

// A page can contain gaps (other chats share the sequence). Only omit rows the
// client actually holds. No overlap means we need the normal paginated response.
export function missingMessages(sequences: number[], known: string | null) {
  if (!known || known.length > RECENT_MESSAGES * 11) return null;
  const received = new Set(known.split(",").map(Number));
  const page = sequences.slice(0, RECENT_MESSAGES);
  const missing = page.filter((sequence) => !received.has(sequence));
  return missing.length === page.length ? null : missing;
}

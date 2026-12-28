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

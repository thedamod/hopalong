import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ChatIdentity } from "@/components/chat-identity";
import { Button } from "@/components/ui/button";
import { MessagesWorkspace } from "@/components/messages-workspace";
import { currentUser } from "@/lib/auth";
import { listChats, listMessages } from "@/lib/db/messages";

export const metadata = { title: "Messages | RYDE" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ chat?: string }> }) {
  const [user, params] = await Promise.all([currentUser(), searchParams]);
  if (!user) redirect("/");
  if (params.chat !== undefined && !z.uuid().safeParse(params.chat).success) notFound();

  const openId = params.chat?.toLowerCase();
  const { inbox, tag } = await listChats(user.id, openId);
  const chat = inbox.find((item) => item.id === openId) ?? null;
  if (params.chat && !chat) notFound();
  const thread = chat ? await listMessages(chat.id) : null;

  return <div className="chat-page">
    <header className="site-header">
      <div className="site-nav shell" data-chat-open={Boolean(chat)}>
        <Link href="/" className="brand">RYDE</Link>
        <nav className="nav-actions" aria-label="Main navigation">
          <Link href="/about">About</Link>
          <Link href="/#my-trips">My rides</Link>
          <Link href="/messages" aria-current="page">Messages</Link>
        </nav>
      </div>
      {chat && (
        <div className="chat-mobile-header shell">
          <Button asChild size="icon" className="chat-back">
            <Link href="/messages" aria-label="Back to messages"><ChevronLeft /></Link>
          </Button>
          <ChatIdentity name={chat.name} route={chat.route} />
        </div>
      )}
    </header>
    <main className="shell chat-main">
      <h1 className="sr-only">Messages</h1>
      <MessagesWorkspace key={chat?.id ?? "inbox"} userId={user.id} initialTag={tag} initialInbox={inbox} chat={chat} initialThread={thread} />
    </main>
  </div>;
}

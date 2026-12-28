import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { MessagesWorkspace } from "@/components/messages-workspace";
import { currentUser } from "@/lib/auth";
import { findChat, listChats, listMessages } from "@/lib/db/messages";

export const metadata = { title: "Messages | RYDE" };

export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ chat?: string }> }) {
  const [user, params] = await Promise.all([currentUser(), searchParams]);
  if (!user) redirect("/");
  if (params.chat !== undefined && !z.uuid().safeParse(params.chat).success) notFound();

  const [inbox, chat] = await Promise.all([
    listChats(user.id),
    params.chat ? findChat(user.id, params.chat) : null,
  ]);
  if (params.chat && !chat) notFound();
  const thread = chat ? await listMessages(chat.id) : null;

  return <>
    <header className="site-header">
      <div className="site-nav shell">
        <Link href="/" className="brand">RYDE</Link>
        <nav className="nav-actions" aria-label="Main navigation">
          <Link href="/about">About</Link>
          <Link href="/#my-trips">My rides</Link>
          <Link href="/messages" aria-current="page">Messages</Link>
        </nav>
      </div>
    </header>
    <main className="shell chat-main">
      <h1 className="sr-only">Messages</h1>
      <MessagesWorkspace key={chat?.id ?? "inbox"} userId={user.id} initialInbox={inbox} chat={chat} initialThread={thread} />
    </main>
  </>;
}

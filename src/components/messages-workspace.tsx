"use client";

import Link from "next/link";
import { ArrowUp, ChevronLeft, MessageCircle } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { MESSAGE_LIMIT, type Chat, type ChatMessage, type MessagePage } from "@/lib/messages";
import { Button } from "./ui/button";

function merge(previous: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort((a, b) => a.sequence - b.sequence);
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
}

function stamp(value: string, includeTime = false) {
  const date = new Date(value);
  const now = new Date();
  const today = date.toDateString() === now.toDateString();
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = today ? "Today" : date.toLocaleDateString(undefined, {
    month: "short", day: "numeric", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  return includeTime ? `${day}, ${time}` : today ? time : day;
}

export function MessagesWorkspace({ userId, initialInbox, chat, initialThread }: {
  userId: string;
  initialInbox: Chat[];
  chat: Chat | null;
  initialThread: MessagePage | null;
}) {
  const [inbox, setInbox] = useState(initialInbox);
  const [thread, setThread] = useState(initialThread ?? { messages: [], hasOlder: false });
  const [active, setActive] = useState(chat?.active ?? false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  const timeline = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const historyHeight = useRef<number | null>(null);
  const retry = useRef<{ id: string; body: string } | null>(null);
  const endpoint = chat ? `/api/messages?chat=${chat.id}` : "/api/messages";
  const { messages, hasOlder } = thread;
  const lastId = messages.at(-1)?.id;

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const data: { inbox: Chat[]; thread: MessagePage | null; active?: boolean } = await response.json();
        if (controller.signal.aborted) return;
        setInbox(data.inbox);
        setDisconnected(false);
        if (typeof data.active === "boolean") setActive(data.active);
        const latest = data.thread;
        if (latest) setThread((previous) => {
          const first = latest.messages[0];
          const last = previous.messages.at(-1);
          if (!last || (latest.hasOlder && first && first.sequence > last.sequence)) return latest;
          return { ...previous, messages: merge(previous.messages, latest.messages) };
        });
      } catch {
        if (!controller.signal.aborted) setDisconnected(true);
      } finally {
        pending = false;
      }
    }

    const timer = window.setInterval(refresh, 4000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [endpoint]);

  useLayoutEffect(() => {
    const node = timeline.current;
    if (!node) return;
    if (historyHeight.current !== null) {
      node.scrollTop += node.scrollHeight - historyHeight.current;
      historyHeight.current = null;
    } else if (follow.current) node.scrollTop = node.scrollHeight;
  }, [lastId, messages.length]);

  async function loadEarlier() {
    const first = messages[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    setError("");
    try {
      const response = await fetch(`${endpoint}&before=${first.sequence}`);
      if (!response.ok) throw new Error();
      const page: MessagePage = await response.json();
      if (timeline.current && page.messages.length) historyHeight.current = timeline.current.scrollHeight;
      setThread((previous) => ({ messages: merge(previous.messages, page.messages), hasOlder: page.hasOlder }));
    } catch {
      setError("Couldn’t load earlier messages.");
    } finally {
      setLoadingOlder(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!chat || !active || !body || sending) return;
    const id = retry.current?.body === body ? retry.current.id : crypto.randomUUID();
    retry.current = { id, body };
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/messages", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat: chat.id, id, body }),
      });
      if (!response.ok) throw new Error();
      const message: ChatMessage = await response.json();
      follow.current = true;
      setThread((previous) => ({ ...previous, messages: merge(previous.messages, [message]) }));
      setInbox((previous) => [{ ...chat, lastMessage: body, lastAt: message.createdAt }, ...previous.filter(({ id }) => id !== chat.id)]);
      setDraft((current) => current.trim() === body ? "" : current);
      retry.current = null;
    } catch {
      setError("Couldn’t send. Try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="chat-workspace" data-open={Boolean(chat)}>
      <aside className="chat-inbox" aria-label="Inbox">
        <nav aria-label="Conversations">
          {inbox.map((item) => (
            <Link key={item.id} className="chat-preview" href={`/messages?chat=${item.id}`} aria-current={chat?.id === item.id ? "page" : undefined}>
              <span className="chat-avatar" aria-hidden="true">{initials(item.name)}</span>
              <div className="chat-preview-content">
                <div className="chat-preview-title">
                  <strong>{item.name}</strong>
                  {item.lastAt && <time dateTime={item.lastAt} suppressHydrationWarning>{stamp(item.lastAt)}</time>}
                </div>
                <p>{item.lastMessage ?? item.route}</p>
              </div>
            </Link>
          ))}
        </nav>
        {!inbox.length && <div className="chat-inbox-empty">
          <p className="empty-message">No conversations yet.</p>
          <Link href="/#my-trips">My rides</Link>
        </div>}
        {!chat && disconnected && <p className="inline-error" role="status">Couldn’t refresh messages. Reconnecting…</p>}
      </aside>
      {chat ? (
        <section className="chat-thread" aria-label={`Conversation with ${chat.name}`}>
          <header className="chat-thread-header">
            <Button asChild size="icon" className="chat-back">
              <Link href="/messages" aria-label="Back to messages"><ChevronLeft /></Link>
            </Button>
            <span className="chat-avatar" aria-hidden="true">{initials(chat.name)}</span>
            <div><h2>{chat.name}</h2><p>{chat.route}</p></div>
          </header>
          <div className="chat-scroll" ref={timeline} onScroll={(event) => {
            const node = event.currentTarget;
            follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 64;
          }}>
            <div className="chat-history">
              {hasOlder && <Button size="sm" className="chat-earlier" onClick={loadEarlier} disabled={loadingOlder}>
                {loadingOlder ? "Loading…" : "Load earlier messages"}
              </Button>}
              {!messages.length && <p className="chat-placeholder">No messages yet.</p>}
              <ol aria-label="Message history" aria-live="polite">
                {messages.map((message, index) => {
                  const prior = messages[index - 1];
                  const showTime = !prior || Date.parse(message.createdAt) - Date.parse(prior.createdAt) >= 30 * 60000;
                  const own = message.senderId === userId;
                  return (
                    <li key={message.id} data-own={own} data-grouped={!showTime && prior.senderId === message.senderId}>
                      {showTime && <time dateTime={message.createdAt} suppressHydrationWarning>{stamp(message.createdAt, true)}</time>}
                      <p className="chat-bubble"><span className="sr-only">{own ? "You" : chat.name}: </span>{message.body}</p>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
          <div className="chat-compose-area">
            {(error || disconnected) && <p className="inline-error" role="status">{error || "Couldn’t refresh messages. Reconnecting…"}</p>}
            {active ? (
              <form className="chat-composer" onSubmit={send}>
                <textarea rows={1} aria-label="Message" placeholder="Message" maxLength={MESSAGE_LIMIT}
                  value={draft} onChange={(event) => {
                    setDraft(event.target.value);
                    if (retry.current?.body !== event.target.value.trim()) retry.current = null;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <Button type="submit" size="icon" aria-label="Send message" disabled={sending || !draft.trim()}><ArrowUp /></Button>
              </form>
            ) : <p className="chat-closed">Trip closed</p>}
          </div>
        </section>
      ) : (
        <div className="chat-unselected">
          <MessageCircle size={24} strokeWidth={1.5} />
          <p>{inbox.length ? "Select a conversation" : "Messages appear after a ride is approved"}</p>
        </div>
      )}
    </div>
  );
}

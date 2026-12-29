"use client";

import Link from "next/link";
import { ArrowUp, MessageCircle } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { feedReader, pollVisible } from "@/lib/polling";
import { MESSAGE_LIMIT, mergeMessages, messageWindow, updateThread, type Chat, type ChatFeed, type MessagePage, type MessageReceipt } from "@/lib/messages";
import { ChatAvatar, ChatIdentity } from "./chat-identity";
import { Button } from "./ui/button";

function stamp(value: string | number, includeTime = false) {
  const date = new Date(value);
  const now = new Date();
  const today = date.toDateString() === now.toDateString();
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const day = today ? "Today" : date.toLocaleDateString(undefined, {
    month: "short", day: "numeric", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  return includeTime ? `${day}, ${time}` : today ? time : day;
}

export function MessagesWorkspace({ initialInbox, chat, initialThread, initialTag }: {
  initialInbox: Chat[];
  initialTag: string;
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
  const lastId = messages.at(-1)?.sequence;
  const known = useRef("");
  useLayoutEffect(() => {
    known.current = messageWindow(thread);
  }, [thread]);

  useEffect(() => {
    const read = feedReader<ChatFeed>(endpoint, initialTag);
    return pollVisible(async (signal) => {
      try {
        const data = await read(signal, known.current ? { "X-Message-Window": known.current } : {});
        if (signal.aborted) return;
        setDisconnected(false);
        if (!data) return;
        if ("change" in data) {
          const { index, chat: updated } = data.change;
          setInbox((previous) => {
            const next = previous.filter(({ id }) => id !== updated.id);
            next.splice(index, 0, updated);
            return next;
          });
          setActive(updated.active);
        } else {
          setInbox(data.inbox);
          const updated = data.inbox.find(({ id }) => id === chat?.id);
          if (updated) setActive(updated.active);
        }
        const latest = data.thread;
        if (latest) setThread((previous) => updateThread(previous, latest));
      } catch {
        if (!signal.aborted) setDisconnected(true);
      }
    }, 4_000, 20_000);
  }, [endpoint, initialTag, chat?.id]);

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
      // A large burst may have replaced the visible window while this page was in flight.
      if (timeline.current && page.messages.length) historyHeight.current = timeline.current.scrollHeight;
      setThread((previous) => previous.messages[0]?.sequence !== first.sequence ? previous : {
        messages: mergeMessages(previous.messages, page.messages), hasOlder: page.hasOlder,
      });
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
      const receipt: MessageReceipt = await response.json();
      const message = { ...receipt, body, own: true };
      follow.current = true;
      setThread((previous) => ({ ...previous, messages: mergeMessages(previous.messages, [message]) }));
      setInbox((previous) => [{ ...chat, lastMessage: Array.from(body).slice(0, 160).join(""), lastAt: new Date(message.createdAt).toISOString() }, ...previous.filter(({ id }) => id !== chat.id)]);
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
            <Link prefetch={false} key={item.id} className="chat-preview" href={`/messages?chat=${item.id}`} aria-current={chat?.id === item.id ? "page" : undefined}>
              <ChatAvatar name={item.name} />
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
          <div className="chat-thread-header">
            <ChatIdentity name={chat.name} route={chat.route} />
          </div>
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
                  const showTime = !prior || message.createdAt - prior.createdAt >= 30 * 60000;
                  const own = message.own;
                  return (
                    <li key={message.sequence} data-own={own} data-grouped={!showTime && prior.own === own}>
                      {showTime && <time dateTime={new Date(message.createdAt).toISOString()} suppressHydrationWarning>{stamp(message.createdAt, true)}</time>}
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

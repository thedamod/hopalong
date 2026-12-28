export function ChatAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <span className="chat-avatar" aria-hidden="true">{initials}</span>;
}

export function ChatIdentity({ name, route }: { name: string; route: string }) {
  return <>
    <ChatAvatar name={name} />
    <div className="chat-identity">
      <strong>{name}</strong>
      <p>{route}</p>
    </div>
  </>;
}

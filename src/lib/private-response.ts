import { createHash } from "node:crypto";

export const privateHeaders = { "Cache-Control": "private, no-store" };

// Validators save transfer on a poll. They never replace authentication or authorize a read.
export function privateTag(userId: string, version: string) {
  const digest = createHash("sha256").update(JSON.stringify(userId)).update(version).digest("base64url");
  return `W/"${digest}"`;
}

export function unchanged(request: Request, tag: string) {
  if (request.headers.get("If-None-Match") === tag) {
    return new Response(null, { status: 304, headers: { ...privateHeaders, ETag: tag } });
  }
}

// A single validator covers both the other inbox rows and the open thread.
// When only the second half changes, the client can keep the rest of its inbox.
export function feedTag(userId: string, openId: string | undefined, inbox: unknown[], index: number, sequences: number[]) {
  const digest = (data: unknown) => createHash("sha256").update(JSON.stringify([userId, openId, data])).digest("base64url").slice(0, 22);
  const inboxPrefix = `W/"${digest(inbox.filter((_, i) => i !== index))}.`;
  return { inboxPrefix, tag: `${inboxPrefix}${digest([index, inbox[index], sequences])}"` };
}

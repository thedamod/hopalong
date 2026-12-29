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

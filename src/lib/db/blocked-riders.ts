import "server-only";
import { sql, type SQLWrapper } from "drizzle-orm";
import { blockedEmails } from "../blocked-access";

// Fixed table/column names and parameterized values; no database query when
// the configured blocklist is empty.
export function accountNotBlocked(id: SQLWrapper | string) {
  const emails = blockedEmails(process.env.RYDE_BLOCKED_EMAILS);
  if (!emails.length) return sql`true`;
  return sql`not exists (select 1 from "user" as blocked_account
    where blocked_account.id = ${id} and lower(trim(blocked_account.email)) in (${sql.join(emails.map(email => sql`${email}`), sql`, `)}))`;
}

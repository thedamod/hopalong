import "server-only";
import nodemailer from "nodemailer";
import { formatRideNotification } from "./ride-email";
import { claimRideNotifications, pendingNotificationIds, recordRideNotifications } from "./db/ride-notifications";

function smtpConfig() {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_APP_PASSWORD?.replace(/\s/g, "");
  const origin = process.env.BETTER_AUTH_URL;
  return user && pass && origin ? { user, pass, origin } : null;
}

type Config = NonNullable<ReturnType<typeof smtpConfig>>;
const CONCURRENCY = 2;

function createTransport(config: Config) {
  return nodemailer.createTransport({
    pool: true, maxConnections: CONCURRENCY,
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
}

// Only claim messages we can start immediately. Reuse the SMTP connections
// for subsequent pairs, and record both outcomes with one database update.
async function deliver(ids: string[], config: Config, transport: ReturnType<typeof createTransport>) {
  const claimed = await claimRideNotifications(ids);
  const results = await Promise.all(claimed.map(async (notification) => {
    try {
      const { subject, text, html } = formatRideNotification(notification, config.origin);
      const info = await transport.sendMail({
        from: { name: "RYDE", address: config.user },
        to: { name: notification.hostName, address: notification.hostEmail },
        subject, text, html,
        disableFileAccess: true, disableUrlAccess: true,
      });
      if (!info.accepted?.length) throw new Error("Mail rejected");
      return { id: notification.id, sent: true };
    } catch {
      // Never automatically retry an uncertain SMTP delivery.
      console.error("Ride notification delivery failed");
      return { id: notification.id, sent: false };
    }
  }));
  await recordRideNotifications(results);
  return results;
}

export async function notifyRideOwner(id: string) {
  const config = smtpConfig();
  if (!config) return;
  const transport = createTransport(config);
  try { await deliver([id], config, transport); }
  catch { console.error("Ride notification processing failed"); }
  finally { transport.close(); }
}

export async function sendPendingRideNotifications() {
  const config = smtpConfig();
  if (!config) return { ok: false as const, error: "SMTP is not configured." };
  const transport = createTransport(config);
  try {
    const [verified, ids] = await Promise.all([
      transport.verify().catch(() => false), pendingNotificationIds(10),
    ]);
    if (!verified) return { ok: false as const, error: "Google SMTP authentication failed. No notifications sent." };

    let sent = 0, failed = 0;
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
      const results = await deliver(ids.slice(i, i + CONCURRENCY), config, transport);
      for (const result of results) {
        if (result.sent) sent++;
        else failed++;
      }
    }
    const remaining = (await pendingNotificationIds(1)).length > 0;
    return { ok: true as const, sent, failed, skipped: ids.length - sent - failed, remaining };
  } finally { transport.close(); }
}

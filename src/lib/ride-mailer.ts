import "server-only";
import nodemailer from "nodemailer";
import { formatRideNotification } from "./ride-email";
import { claimRideNotification, pendingNotificationIds, recordRideNotification } from "./db/ride-notifications";

function smtpConfig() {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_APP_PASSWORD?.replace(/\s/g, "");
  const origin = process.env.BETTER_AUTH_URL;
  return user && pass && origin ? { user, pass, origin } : null;
}

function createTransport(config: NonNullable<ReturnType<typeof smtpConfig>>) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
}

export type NotificationResult = "sent" | "failed" | "skipped" | "unconfigured";

export async function notifyRideOwner(id: string): Promise<NotificationResult> {
  const config = smtpConfig();
  if (!config) return "unconfigured";
  let claimed = false;
  let transport: ReturnType<typeof createTransport> | undefined;
  try {
    const notification = await claimRideNotification(id);
    if (!notification) return "skipped";
    claimed = true;
    transport = createTransport(config);
    const { subject, text, html } = formatRideNotification(notification, config.origin);
    const info = await transport.sendMail({
      from: { name: "RYDE", address: config.user },
      to: { name: notification.hostName, address: notification.hostEmail },
      subject, text, html,
      disableFileAccess: true, disableUrlAccess: true,
    });
    if (!info.accepted?.length) throw new Error("Mail rejected");
    await recordRideNotification(id, "sent");
    return "sent";
  } catch {
    // Never automatically retry an uncertain SMTP delivery.
    if (claimed) await recordRideNotification(id, "failed").catch(() => {});
    console.error("Ride notification delivery failed");
    return "failed";
  } finally { transport?.close(); }
}

export async function sendPendingRideNotifications() {
  const config = smtpConfig();
  if (!config) return { ok: false as const, error: "SMTP is not configured." };
  const verifier = createTransport(config);
  try { await verifier.verify(); }
  catch { return { ok: false as const, error: "Google SMTP authentication failed. No notifications sent." }; }
  finally { verifier.close(); }
  const ids = await pendingNotificationIds(10);
  let sent = 0, failed = 0, skipped = 0;
  // Small sequential batches to remain within execution and provider limits.
  for (const id of ids) {
    const outcome = await notifyRideOwner(id);
    if (outcome === "sent") sent++;
    else if (outcome === "failed") failed++;
    else skipped++;
  }
  const remaining = (await pendingNotificationIds(1)).length > 0;
  return { ok: true as const, sent, failed, skipped, remaining };
}

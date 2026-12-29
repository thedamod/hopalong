import "server-only";
import nodemailer from "nodemailer";
import { formatRideNotification, verifiedCampusAddress, type RideNotification } from "./ride-email";

export async function notifyRideOwner(notification: RideNotification) {
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_APP_PASSWORD?.replace(/\s/g, "");
  const origin = process.env.BETTER_AUTH_URL;
  if (!user || !pass || !origin || !verifiedCampusAddress(notification.hostEmail)) return;
  // Port 465 is implicit TLS; never use a normal Google account password.
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true,
    auth: { user, pass },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
  try {
    const { subject, text, html } = formatRideNotification(notification, origin);
    await transport.sendMail({
      from: { name: "RYDE", address: user },
      to: { name: notification.hostName, address: notification.hostEmail },
      subject, text, html,
      disableFileAccess: true, disableUrlAccess: true,
    });
  } catch {
    // Do not leak account details, request content or SMTP credentials into logs.
    console.error("Ride notification delivery failed");
  } finally {
    transport.close();
  }
}

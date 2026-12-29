export type RideNotification = {
  id: string;
  hostEmail: string;
  hostName: string;
  requesterName: string;
  from: string;
  to: string;
  leavesAt: string;
};

export function verifiedCampusAddress(email: string) {
  return /^[a-z0-9._%+-]+@hyderabad\.bits-pilani\.ac\.in$/i.test(email);
}

export function requestPath(id: string, decision: "approve" | "decline") {
  return `/requests/${encodeURIComponent(id)}?decision=${decision}`;
}

function escape(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[char] ?? char));
}

export function formatRideNotification(data: RideNotification, origin: string) {
  const base = new URL(origin);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && base.hostname === "localhost")) {
    throw new Error("Invalid mail application origin");
  }
  const approve = new URL(requestPath(data.id, "approve"), base.origin).href;
  const decline = new URL(requestPath(data.id, "decline"), base.origin).href;
  const date = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short",
    year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  }).format(new Date(data.leavesAt)) + " IST";
  const subject = "New request to join your ride | RYDE";
  const text = [
    `Hi ${data.hostName},`, `${data.requesterName} has requested to join your ride.`,
    `${data.from} → ${data.to}`, date, "",
    `Approve: ${approve}`, `Decline: ${decline}`, "",
    "Sign in to RYDE and confirm your decision.", "", "The RYDE team", "Campus rides, together.",
  ].join("\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"><title>New ride request</title></head>
<body style="margin:0;background-color:#0b0b0b;color:#ededed;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#0b0b0b"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#111111;border:1px solid #222222;border-radius:16px;"><tr><td style="padding:28px;">
<div style="font-size:20px;font-weight:700;letter-spacing:-1px;color:#ffffff;margin:0 0 28px;">RYDE</div>
<h1 style="font-size:26px;line-height:1.2;font-weight:600;letter-spacing:-0.8px;color:#ededed;margin:0 0 16px;">New ride request</h1>
<p style="font-size:15px;line-height:1.6;color:#ededed;margin:0 0 20px;">Hi ${escape(data.hostName)},<br><strong>${escape(data.requesterName)}</strong> has requested to join your ride.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-top:1px solid #222222;border-bottom:1px solid #222222;"><tr><td style="padding:16px 0;">
<p style="margin:0 0 5px;font-size:16px;font-weight:600;line-height:1.5;color:#ededed;">${escape(data.from)} &rarr; ${escape(data.to)}</p>
<p style="margin:0;color:#a3a3a3;font-size:13px;line-height:1.5;">${escape(date)}</p>
</td></tr></table>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 12px;"><tr>
<td bgcolor="#ffffff" style="border-radius:24px;"><a href="${escape(approve)}" style="display:inline-block;padding:12px 20px;font-size:14px;font-weight:600;line-height:20px;color:#0b0b0b;text-decoration:none;border-radius:24px;">Approve</a></td>
<td width="10"></td><td bgcolor="#292929" style="border-radius:24px;"><a href="${escape(decline)}" style="display:inline-block;padding:12px 20px;font-size:14px;font-weight:600;line-height:20px;color:#ff6b6b;text-decoration:none;border-radius:24px;">Decline</a></td>
</tr></table>
<p style="margin:0 0 28px;font-size:12px;line-height:1.5;color:#a3a3a3;">Sign in to RYDE and confirm your decision.</p>
<p style="margin:0;font-size:14px;line-height:1.5;color:#ededed;">The RYDE team<br><span style="color:#a3a3a3;font-size:13px;">Campus rides, together.</span></p>
</td></tr></table>
</td></tr></table></body></html>`;
  return { subject, text, html, approve, decline };
}

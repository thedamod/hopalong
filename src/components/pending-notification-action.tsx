"use client";

import { useState } from "react";
import { emailPendingRideOwners } from "@/app/admin/actions";
import { Button } from "./ui/button";

export function PendingNotificationAction() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function send() {
    setBusy(true);
    setResult("");
    try {
      const response = await emailPendingRideOwners();
      if (!response.ok) { setResult(response.error); return; }
      setResult(`${response.sent} sent · ${response.failed} failed · ${response.skipped} skipped${response.remaining ? " · More pending, run again" : " · No more pending notifications"}`);
    } catch { setResult("Could not confirm delivery. Check the logs before retrying."); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap items-center gap-3 my-4">
    <Button type="button" size="sm" disabled={busy} onClick={() => void send()}>{busy ? "Sending…" : "Email pending ride owners"}</Button>
    {result && <p className="text-sm text-[var(--muted-foreground)]" role="status">{result}</p>}
  </div>;
}

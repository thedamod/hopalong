"use client";

import { useState } from "react";
import { removeBlockedAccountRides } from "@/app/admin/actions";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";

export function BlockedAccountAction({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function confirm() {
    setBusy(true);
    setResult("");
    try {
      const response = await removeBlockedAccountRides(email);
      if (!response.ok) { setResult(response.error); return; }
      setResult(`${response.published} rides and ${response.requests} request-only trips cancelled.`);
      setOpen(false);
    } catch { setResult("Could not confirm removal."); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap items-center gap-2">
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
      <DialogTrigger asChild><Button size="sm" variant="destructive">Remove all rides</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove blocked account’s rides?</DialogTitle>
          <DialogDescription>{email} · Cancels all remaining published and request-only trips, preserving moderation history.</DialogDescription>
        </DialogHeader>
        {result && <p role="alert" className="text-sm text-destructive">{result}</p>}
        <DialogFooter>
          <Button disabled={busy} onClick={() => setOpen(false)}>Keep unchanged</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>{busy ? "Removing…" : "Remove all rides"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {!open && result && <p role="status" className="text-sm">{result}</p>}
  </div>;
}

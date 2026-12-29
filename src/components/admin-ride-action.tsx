"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cancelManagedRide, removeManagedRider } from "@/app/admin/actions";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";

type Props = { rideId: string; label: string } & (
  { kind: "cancel" } | { kind: "remove"; connectionId: string }
);

export function AdminRideAction(props: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancel = props.kind === "cancel";
  const verb = cancel ? "Cancel ride" : "Remove rider";

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const result = props.kind === "cancel"
        ? await cancelManagedRide(props.rideId)
        : await removeManagedRider(props.rideId, props.connectionId);
      if (!result.ok) { setError(result.error); return; }
      setOpen(false);
      router.refresh();
    } catch {
      setError("Could not update this ride. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open={open} onOpenChange={(next) => {
    if (!busy) { setOpen(next); setError(""); }
  }}>
    <DialogTrigger asChild>
      <Button variant="destructive" size="sm">{verb}</Button>
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{verb}?</DialogTitle>
        <DialogDescription>{cancel
          ? `Cancel ${props.label}’s ride? It will no longer be available.`
          : `Remove ${props.label}? Their seat and ride access will be revoked.`}
        </DialogDescription>
      </DialogHeader>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Keep unchanged</Button>
        <Button type="button" variant="destructive" disabled={busy} onClick={() => void confirm()}>{busy ? "Updating…" : verb}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

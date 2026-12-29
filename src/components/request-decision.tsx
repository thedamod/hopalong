"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { answerRide } from "@/app/ride-actions";
import { Button } from "@/components/ui/button";

export function RequestSignIn({ callbackPath, failed }: { callbackPath: string; failed: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(failed ? "Google sign-in failed. Try again." : "");
  async function signIn() {
    setBusy(true);
    setError("");
    try {
      const response = await authClient.signIn.social({
        provider: "google", callbackURL: callbackPath, errorCallbackURL: callbackPath + "&signin=failed",
      });
      if (response.error) setError("Could not start Google sign-in.");
    } catch { setError("Could not start Google sign-in."); }
    finally { setBusy(false); }
  }
  return <div className="space-y-3">
    <Button disabled={busy} onClick={() => void signIn()}>Continue with Google</Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}

export function ConfirmRequest({ id, decision, label }: { id: string; decision: "approve" | "decline"; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const result = await answerRide(id, decision === "approve" ? "accepted" : "declined");
      if (!result.ok) { setError(result.error); return; }
      setComplete(true);
      router.refresh();
    } catch { setError("Could not update this request. Try again."); }
    finally { setBusy(false); }
  }
  if (complete) return <p role="status">Request {decision === "approve" ? "approved" : "declined"}.</p>;
  return <div className="space-y-3">
    <Button disabled={busy} className={decision === "decline" ? "bg-[#292929] text-[#ff6b6b] hover:bg-[#333333]" : undefined} onClick={() => void confirm()}>{busy ? "Updating…" : `Confirm ${label.toLowerCase() === "approve" ? "approval" : "decline"}`}</Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}

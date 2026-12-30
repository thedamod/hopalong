"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentAdmin } from "@/lib/admin-auth";
import { adminCancelRide, adminRemoveRider, adminCancelBlockedAccountRides } from "@/lib/db/admin-rides";
import { RideError } from "@/lib/db/rides";

type Result = { ok: true } | { ok: false; error: string };

async function moderate(operation: () => Promise<void>): Promise<Result> {
  try {
    // Every mutation must independently authenticate and authorize the caller.
    if (!(await currentAdmin())) return { ok: false, error: "Admin access required." };
    await operation();
    revalidatePath("/admin");
    return { ok: true };
  } catch (error) {
    if (error instanceof RideError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: "Invalid ride or rider." };
    console.error("Admin moderation failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, error: "Could not update this ride. Try again." };
  }
}

export async function cancelManagedRide(rideId: string) {
  return moderate(() => adminCancelRide(z.uuid().parse(rideId)));
}

export async function removeManagedRider(rideId: string, connectionId: string) {
  return moderate(() => adminRemoveRider(z.uuid().parse(rideId), z.uuid().parse(connectionId)));
}

// A one-time backfill uses the same persistent claim as new-request emails.
export async function emailPendingRideOwners() {
  if (!(await currentAdmin())) return { ok: false as const, error: "Admin access required." };
  try {
    const { sendPendingRideNotifications } = await import("@/lib/ride-mailer");
    return await sendPendingRideNotifications();
  } catch {
    return { ok: false as const, error: "Could not process pending notifications. Check delivery state before retrying." };
  }
}

export async function removeBlockedAccountRides(email: string) {
  if (!(await currentAdmin())) return { ok: false as const, error: "Admin access required." };
  try {
    const result = await adminCancelBlockedAccountRides(z.string().max(254).email().parse(email));
    revalidatePath("/admin");
    return { ok: true as const, ...result };
  } catch (error) {
    return { ok: false as const, error: error instanceof RideError ? error.message : "Could not remove blocked account’s rides." };
  }
}

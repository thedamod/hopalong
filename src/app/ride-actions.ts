"use server";

import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { cancelRide, decideRide, publishRide, readContact, requestRide, RideError, riderPhone, savePhone, searchRides } from "@/lib/db/rides";
import { roadEstimates } from "@/lib/road-estimates";
import { draftSchema, type Draft } from "@/lib/trips";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

async function run<T>(operation: (userId: string) => Promise<T>, needsPhone = true): Promise<Result<T>> {
  try {
    const user = await currentUser();
    if (!user) throw new RideError("Sign in with Google to continue.");
    if (needsPhone && !(await riderPhone(user.id))) throw new RideError("Add your phone number to continue.");
    return { ok: true, value: await operation(user.id) };
  } catch (error) {
    if (error instanceof RideError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: "Check your trip details and try again." };
    console.error("Ride action failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function updatePhone(value: string) {
  return run(async (userId) => {
    if (typeof value !== "string" || value.length > 32) throw new RideError("Enter a valid phone number.");
    const phone = parsePhoneNumberFromString(value, { defaultCountry: "IN", extract: false });
    if (!phone?.isValid() || phone.ext) throw new RideError("Enter a valid phone number, including the country code for numbers outside India.");
    await savePhone(userId, phone.number);
    return phone.number;
  }, false);
}

export async function findRides(draft: Draft) {
  return run((userId) => searchRides(userId, draftSchema.parse(draft)));
}

export async function estimateRide(draft: Draft, targetId: string) {
  return run(async (userId) => {
    const trip = draftSchema.parse(draft);
    const id = z.uuid().parse(targetId);
    const match = (await searchRides(userId, trip)).find((ride) => ride.id === id);
    if (!match) throw new RideError("That trip is no longer a match.");
    return roadEstimates(trip.direction, trip.point, match.point);
  });
}

export async function postRide(draft: Draft) {
  return run((userId) => publishRide(userId, draftSchema.parse(draft)));
}

export async function connectRide(draft: Draft, targetId: string) {
  return run((userId) => requestRide(userId, draftSchema.parse(draft), z.uuid().parse(targetId)));
}

export async function removeRide(id: string) {
  return run((userId) => cancelRide(userId, z.uuid().parse(id)));
}

export async function answerRide(id: string, status: "accepted" | "declined") {
  return run((userId) => decideRide(userId, z.uuid().parse(id), z.enum(["accepted", "declined"]).parse(status)));
}

export async function revealContact(id: string) {
  return run((userId) => readContact(userId, z.uuid().parse(id)));
}

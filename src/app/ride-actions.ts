"use server";

import { after } from "next/server";
import { z } from "zod";
import { privateTag } from "@/lib/private-response";
import { currentUser } from "@/lib/auth";
import { cancelRide, decideRide, publishRide, readContact, requestRide, RideError, missingRiderProfile, savePhone, searchRides } from "@/lib/db/rides";
import { itineraryEstimates, roadEstimates } from "@/lib/road-estimates";
import { draftSchema } from "@/lib/trip-schemas";
import { CAMPUS, matchSummary, MAX_STOPS, MAX_VACANCIES, type Draft } from "@/lib/trips";

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

async function run<T>(operation: (userId: string) => Promise<T>): Promise<Result<T>> {
  try {
    const user = await currentUser();
    if (!user) throw new RideError("Sign in with Google to continue.");
    return { ok: true, value: await operation(user.id) };
  } catch (error) {
    if (missingRiderProfile(error)) return { ok: false, error: "Add your phone number to continue." };
    if (error instanceof RideError) return { ok: false, error: error.message };
    if (error instanceof z.ZodError) return { ok: false, error: "Check your trip details and try again." };
    console.error("Ride action failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function updatePhone(value: string) {
  return run(async (userId) => {
    if (typeof value !== "string" || value.length > 32) throw new RideError("Enter a valid phone number.");
    const { parsePhoneNumberFromString } = await import("libphonenumber-js/max");
    const phone = parsePhoneNumberFromString(value, { defaultCountry: "IN", extract: false });
    if (!phone?.isValid() || phone.ext) throw new RideError("Enter a valid phone number, including the country code for numbers outside India.");
    await savePhone(userId, phone.number);
    return phone.number;
  });
}

export async function findRides(draft: Draft, previousTag?: string) {
  return run(async (userId) => {
    const matches = await searchRides(userId, draftSchema.parse(draft));
    const rides = matches.map(matchSummary);
    const tag = privateTag(userId, JSON.stringify(rides));
    return tag === previousTag ? null : { rides, tag };
  });
}

export async function estimateRide(draft: Draft, targetId: string, stopIndex = 0) {
  return run(async (userId) => {
    const trip = draftSchema.parse(draft);
    const id = z.uuid().parse(targetId);
    const [match] = await searchRides(userId, trip, id);
    const selected = match?.nearby.find((stop) => stop.index === stopIndex);
    if (!match || !selected) throw new RideError("That stop is no longer a match.");
    if (match.stops.length || trip.stops?.length) {
      const offCampus = [match.point, ...match.stops];
      const route = trip.direction === "to-campus"
        ? [...offCampus.slice(stopIndex), CAMPUS]
        : [CAMPUS, ...(stopIndex === 0 ? [...match.stops, match.point] : match.stops.slice(0, stopIndex))];
      const data = await itineraryEstimates(route);
      return data && { kind: "itinerary" as const, places: route.map((point) => point.label), ...data };
    }
    const data = await roadEstimates(trip.direction, trip.point, selected.point);
    return data && { kind: "comparison" as const, data };
  });
}

export async function postRide(draft: Draft, seatCapacity: number) {
  return run((userId) => publishRide(userId, draftSchema.parse(draft), z.int().min(1).max(MAX_VACANCIES).parse(seatCapacity)));
}

export async function connectRide(draft: Draft, targetId: string, stopIndex = 0) {
  return run(async (userId) => {
    const notification = await requestRide(userId, draftSchema.parse(draft), z.uuid().parse(targetId), z.int().min(0).max(MAX_STOPS).parse(stopIndex));
    // Only a newly committed connection sends mail. Never roll back a request on SMTP failure.
    if (notification) after(async () => {
      const { notifyRideOwner } = await import("@/lib/ride-mailer");
      await notifyRideOwner(notification.id);
    });
  });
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

import { z } from "zod";
import { MAX_STOPS } from "./trips";

export const pointSchema = z.object({
  label: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const draftSchema = z.object({
  id: z.uuid(),
  point: pointSchema,
  stops: z.array(pointSchema).max(MAX_STOPS).optional(),
  direction: z.enum(["from-campus", "to-campus"]),
  leavesAt: z.iso.datetime(),
});

export type TransitMode = "bus" | "metro";

export type TransitLeg = {
  mode: TransitMode;
  route: string;
  board: string;
  alight: string;
  departure: string | null;
  arrival: string | null;
};

export type TransitOption = {
  legs: TransitLeg[];
  minutes: number | null;
  walkMinutes: number;
  campusTimetable?: boolean;
};

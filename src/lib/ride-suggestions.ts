export const MATCH_WINDOW_MINUTES = 120;

// Round up so even a departure one millisecond beyond the window is excluded.
export function departureMinutesApart(a: number, b: number): number {
  return Math.ceil(Math.abs(a - b) / 60000);
}

// The search has already filtered by route and availability and sorted by time proximity.
export function rideSuggestions<T extends { minutes: number }>(rides: T[]) {
  const suggested = rides.filter((ride) => ride.minutes <= MATCH_WINDOW_MINUTES);
  return { suggested, alternatives: suggested.length ? [] : rides };
}

// Prompt only after a successful explicit search for an unpublished ride.
export function shouldPromptToPost(rides: { minutes: number }[], configured: boolean, posted: boolean) {
  return configured && !posted && rideSuggestions(rides).suggested.length === 0;
}

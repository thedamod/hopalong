type Identity = { email: string; emailVerified: boolean } | null | undefined;

// Fail closed. Only exact, verified campus email addresses can be allowlisted.
export function isAllowedAdmin(identity: Identity, allowlist: string | undefined): boolean {
  if (!identity?.emailVerified || !allowlist) return false;
  const email = identity.email.trim().toLowerCase();
  if (!/^[^@\s]+@hyderabad\.bits-pilani\.ac\.in$/.test(email)) return false;
  return allowlist.split(",").some((entry) => entry.trim().toLowerCase() === email);
}

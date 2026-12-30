const CAMPUS_ADDRESS = /^[a-z0-9._%+-]+@hyderabad\.bits-pilani\.ac\.in$/;

// Only exact campus account emails; never substring-match a name or wildcard.
export function blockedEmails(config: string | undefined): string[] {
  return [...new Set((config ?? "").split(",")
    .map(entry => entry.trim().toLowerCase()).filter(entry => CAMPUS_ADDRESS.test(entry)))];
}

export function isBlockedEmail(email: string | null | undefined, config: string | undefined): boolean {
  return Boolean(email && blockedEmails(config).includes(email.trim().toLowerCase()));
}

export function canUseCampusAccount(identity: {email: string; emailVerified: boolean} | null | undefined, config: string | undefined) {
  return Boolean(identity?.emailVerified && CAMPUS_ADDRESS.test(identity.email.trim().toLowerCase())
    && !isBlockedEmail(identity.email, config));
}

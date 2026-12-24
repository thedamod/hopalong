import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { headers } from "next/headers";
import { db } from "./db";
import { account, session, user, verification } from "./db/auth-schema";

const CAMPUS_EMAIL_DOMAIN = "hyderabad.bits-pilani.ac.in";

export const authConfigured = Boolean(
  process.env.DATABASE_URL && process.env.BETTER_AUTH_URL && process.env.BETTER_AUTH_SECRET &&
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
);

function createAuth() {
  return betterAuth({
    appName: "HopAlong",
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "pg", schema: { account, session, user, verification } }),
    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID!,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        hd: CAMPUS_EMAIL_DOMAIN,
      },
    },
    account: { encryptOAuthTokens: true },
    disabledPaths: ["/update-user", "/link-social", "/unlink-account", "/get-access-token", "/refresh-token", "/account-info"],
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  if (!authConfigured) return null;
  return auth ??= createAuth();
}

export async function currentUser() {
  const auth = getAuth();
  if (!auth) return null;
  const user = (await auth.api.getSession({ headers: await headers() }))?.user;
  return user?.emailVerified && user.email.toLowerCase().endsWith(`@${CAMPUS_EMAIL_DOMAIN}`) ? user : null;
}

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./auth-schema";

const globalDb = globalThis as typeof globalThis & { hopalongPool?: Pool };

const pool = globalDb.hopalongPool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
if (process.env.NODE_ENV !== "production") globalDb.hopalongPool = pool;

export const db = drizzle(pool, { schema });

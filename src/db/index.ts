import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import dotenv from 'dotenv';
import * as schema from './schema.ts';

dotenv.config({ path: '.env.development.local' });
dotenv.config();

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = Boolean(
  process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.SQL_HOST
);

export function createPool(): Pool | null {
  if (!isDatabaseConfigured) {
    return null;
  }

  if (!global._postgresPool) {
    if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
      global._postgresPool = new Pool({
        connectionString: process.env.DATABASE_URL || process.env.POSTGRES_URL,
        connectionTimeoutMillis: 5000,
        max: 10,
      });
    } else if (process.env.SQL_HOST) {
      global._postgresPool = new Pool({
        host: process.env.SQL_HOST,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
        database: process.env.SQL_DB_NAME,
        max: 10,
        connectionTimeoutMillis: 5000,
      });
    }

    global._postgresPool?.on('error', (error) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', error.message);
    });
  }

  return global._postgresPool || null;
}

function createMockDb() {
  console.warn('[AI Studio] Database not configured — using in-memory fallback store');
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d: any) => d?.data ?? {},
    update: async (d: any) => d?.data ?? {},
    delete: async () => ({}),
  };
  return new Proxy({}, {
    get: (_, prop) => (prop === 'query'
      ? new Proxy({}, { get: () => noOp })
      : async () => []),
  }) as ReturnType<typeof drizzle<typeof schema>>;
}

export const pool = createPool();
export const db = pool ? drizzle(pool, { schema }) : createMockDb();

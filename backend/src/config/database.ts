import mysql, { Pool, RowDataPacket } from 'mysql2/promise';
import { getEnv } from './env';

let pool: Pool | null = null;

export interface DatabaseHealth {
  ok: boolean;
  latencyMs: number;
  appliedMigrations?: number;
  error?: string;
}

/**
 * Returns a shared MySQL2 connection pool using validated configuration.
 */
export function getPool(): Pool {
  if (!pool) {
    const env = getEnv();
    pool = mysql.createPool({
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
      waitForConnections: true,
      connectionLimit: env.DB_CONNECTION_LIMIT,
      queueLimit: 0,
      timezone: 'Z',
      namedPlaceholders: false
    });
  }
  return pool;
}

/**
 * Verifies MySQL connectivity and reads applied migration count when available.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const start = performance.now();
  try {
    const db = getPool();
    await db.query('SELECT 1');

    let appliedMigrations: number | undefined;
    try {
      const [rows] = await db.query<RowDataPacket[]>(
        'SELECT COUNT(*) AS count FROM schema_migrations'
      );
      appliedMigrations = Number(rows[0]?.count ?? 0);
    } catch {
      // schema_migrations may not exist before migrations are applied
      appliedMigrations = undefined;
    }

    return {
      ok: true,
      latencyMs: Number((performance.now() - start).toFixed(2)),
      appliedMigrations
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Number((performance.now() - start).toFixed(2)),
      error: err instanceof Error ? err.message : 'Database connection error'
    };
  }
}

/**
 * Closes the MySQL connection pool cleanly on process shutdown.
 */
export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

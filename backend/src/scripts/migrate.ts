import fs from 'node:fs/promises';
import path from 'node:path';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { getEnv } from '../config/env';
import { logger } from '../common/logger';

async function runMigrations(): Promise<void> {
  const env = getEnv();
  const migrationsDir = path.resolve(__dirname, '..', '..', '..', 'database', 'migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const connection = await mysql.createConnection({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    multipleStatements: true
  });

  try {
    let appliedSet = new Set<string>();
    try {
      const [rows] = await connection.query<RowDataPacket[]>(
        'SELECT filename FROM schema_migrations'
      );
      appliedSet = new Set(rows.map((r) => String(r.filename)));
    } catch {
      // schema_migrations does not exist yet on a fresh database
    }

    for (const file of files) {
      if (appliedSet.has(file)) {
        logger.info({ file }, 'Skipping already applied migration');
        continue;
      }

      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      logger.info({ file }, 'Applying migration');
      await connection.query(sql);
      appliedSet.add(file);
    }

    logger.info({ count: files.length }, 'All migrations checked and up to date');
  } finally {
    await connection.end();
  }
}

runMigrations().catch((err) => {
  logger.error({ err }, 'Migration failed');
  process.exit(1);
});

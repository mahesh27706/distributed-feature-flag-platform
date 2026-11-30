import fs from 'node:fs/promises';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { getEnv } from '../config/env';
import { logger } from '../common/logger';

async function runSeeds(): Promise<void> {
  const env = getEnv();
  const seedsDir = path.resolve(__dirname, '..', '..', '..', 'database', 'seeds');
  const files = (await fs.readdir(seedsDir))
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
    for (const file of files) {
      const sql = await fs.readFile(path.join(seedsDir, file), 'utf8');
      logger.info({ file }, 'Running seed file');
      await connection.query(sql);
    }
    logger.info({ count: files.length }, 'Seed data applied successfully');
  } finally {
    await connection.end();
  }
}

runSeeds().catch((err) => {
  logger.error({ err }, 'Seeding failed');
  process.exit(1);
});

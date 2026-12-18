import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DbClient } from './client.js';

function resolveMigrationSql(filename: string): string {
  const candidates = [
    fileURLToPath(new URL(`./migrations/${filename}`, import.meta.url)),
    fileURLToPath(new URL(`../../src/db/migrations/${filename}`, import.meta.url)),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, 'utf8');
    }
  }
  throw new Error(`Migration file ${filename} not found in ${candidates.join(', ')}`);
}

const MIGRATIONS = [
  { version: '001_init', filename: '001_init.sql' },
  { version: '002_kds_ops', filename: '002_kds_ops.sql' },
] as const;

/** Applies SQL migrations idempotently inside a transaction. */
export function runMigrations(db: DbClient): void {
  db.execRaw(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  for (const migration of MIGRATIONS) {
    const existing = db.queryOne<{ version: string }>(
      'SELECT version FROM schema_migrations WHERE version = ?',
      [migration.version],
    );
    if (existing) {
      continue;
    }

    const sql = resolveMigrationSql(migration.filename);
    db.withTransaction((tx) => {
      tx.execRaw(sql);
      tx.execute(
        'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
        [migration.version, new Date().toISOString()],
      );
    });
  }
}

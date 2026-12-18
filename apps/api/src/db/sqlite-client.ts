import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DbClient, ExecuteResult, SqlParam } from './client.js';

export class SqliteClient implements DbClient {
  public readonly driver = 'sqlite' as const;
  private readonly db: DatabaseSync;
  private inTransaction = false;
  private closed = false;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath, {
      enableForeignKeyConstraints: true,
      timeout: 5000,
    });
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  public queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...params);
    return row as T | undefined;
  }

  public queryAll<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...params);
    return rows as T[];
  }

  public execute(sql: string, params: SqlParam[] = []): ExecuteResult {
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...params);
    return {
      changes: Number(result.changes),
      lastInsertRowid: result.lastInsertRowid,
    };
  }

  public execRaw(sql: string): void {
    this.db.exec(sql);
  }

  public withTransaction<T>(fn: (tx: DbClient) => T): T {
    if (this.inTransaction) {
      // Nested calls reuse the active BEGIN IMMEDIATE transaction cleanly.
      return fn(this);
    }
    this.inTransaction = true;
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn(this);
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback errors if connection is already aborted
      }
      throw err;
    } finally {
      this.inTransaction = false;
    }
  }

  public ping(): boolean {
    if (this.closed) {
      return false;
    }
    try {
      const row = this.queryOne<{ ok: number }>('SELECT 1 AS ok');
      return row?.ok === 1;
    } catch {
      return false;
    }
  }

  public close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}

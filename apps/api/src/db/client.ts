export type SqlParam = null | number | bigint | string | Uint8Array;

export interface ExecuteResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

/**
 * Synchronous database interface implemented by Node 24 `node:sqlite` (`SqliteClient`).
 * Keeping SQLite transactions synchronous prevents interleaved event-loop mutations
 * between `BEGIN IMMEDIATE` and `COMMIT`.
 */
export interface DbClient {
  readonly driver: 'sqlite' | 'postgres';
  queryOne<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined;
  queryAll<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  execute(sql: string, params?: SqlParam[]): ExecuteResult;
  execRaw(sql: string): void;
  withTransaction<T>(fn: (tx: DbClient) => T): T;
  ping(): boolean;
  close(): void;
}

/**
 * Async repository client contract for horizontal multi-instance PostgreSQL deployment.
 * Implemented by `PostgresDbClient` in `postgres-client.ts`.
 */
export interface AsyncDbClient {
  readonly driver: 'postgres';
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  queryAll<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<ExecuteResult>;
  withTransaction<T>(fn: (tx: AsyncDbClient) => Promise<T>): Promise<T>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

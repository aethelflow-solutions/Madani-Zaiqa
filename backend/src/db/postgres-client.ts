import type { AsyncDbClient, ExecuteResult } from './client.js';

/**
 * Production PostgreSQL 16 Driver Parity Stub.
 *
 * When scaling KitchenRoof beyond single-node SQLite (`DB_DRIVER=postgres`), swap in `pg.Pool`
 * behind this `AsyncDbClient` adapter with:
 *   1. Positional `$1, $2, ...` parameter placeholders mapped from repository queries.
 *   2. `BEGIN ISOLATION LEVEL READ COMMITTED` in `withTransaction` + `SELECT ... FOR UPDATE`
 *      on `orders`, `wallet_ledger`, and `idempotency_keys` to preserve atomic double-spend
 *      prevention and slot capacity locking across API pods.
 *   3. `JSONB` for `*_json` metadata columns, `TIMESTAMPTZ` for ISO UTC timestamps, and
 *      `BIGINT` for integer paise fields.
 *   4. `RedisPubSub` replacing the in-process `RealtimeHub` fanout for cross-pod WS/SSE delivery.
 */
export class PostgresClientPlaceholder implements AsyncDbClient {
  public readonly driver = 'postgres' as const;

  constructor(private readonly databaseUrl: string) {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is required for PostgresClientPlaceholder');
    }
  }

  public async queryOne<T = Record<string, unknown>>(): Promise<T | undefined> {
    throw new Error(
      `Postgres driver requires installing 'pg' and connecting to ${this.redactUrl(this.databaseUrl)}. Use DB_DRIVER=sqlite for local/CI zero-daemon mode.`,
    );
  }

  public async queryAll<T = Record<string, unknown>>(): Promise<T[]> {
    throw new Error('Postgres driver is not wired in Prompt 1 local/CI mode.');
  }

  public async execute(): Promise<ExecuteResult> {
    throw new Error('Postgres driver is not wired in Prompt 1 local/CI mode.');
  }

  public async withTransaction<T>(): Promise<T> {
    throw new Error('Postgres driver is not wired in Prompt 1 local/CI mode.');
  }

  public async ping(): Promise<boolean> {
    return false;
  }

  public async close(): Promise<void> {
    // No-op in placeholder
  }

  private redactUrl(url: string): string {
    return url.replace(/\/\/[^@]+@/, '//***:***@');
  }
}

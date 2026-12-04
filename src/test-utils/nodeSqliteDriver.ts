import type { SqlDriver, SqlExecutor, SqlValue } from '@/data/db/driver';

// Node's built-in SQLite. Same engine as the app, so tests exercise the real SQL.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');

export function createTestDriver(): SqlDriver & { close(): void } {
  const db = new DatabaseSync(':memory:');
  const direct: SqlExecutor = {
    exec: async (sql) => void db.exec(sql),
    run: async (sql, params: SqlValue[] = []) => void db.prepare(sql).run(...params),
    all: async <T>(sql: string, params: SqlValue[] = []) =>
      db
        .prepare(sql)
        .all(...params)
        .map((r) => ({ ...r })) as T[],
    get: async <T>(sql: string, params: SqlValue[] = []) => {
      const row = db.prepare(sql).get(...params);
      return (row ? { ...row } : null) as T | null;
    },
  };
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    exec: (sql) => serial(() => direct.exec(sql)),
    run: (sql, p) => serial(() => direct.run(sql, p)),
    all: (sql, p) => serial(() => direct.all(sql, p)),
    get: (sql, p) => serial(() => direct.get(sql, p)),
    transaction: (task) =>
      serial(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          await task(direct);
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      }),
    close: () => db.close(),
  };
}

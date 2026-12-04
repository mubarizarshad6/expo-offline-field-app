import * as SQLite from 'expo-sqlite';

import type { SqlDriver, SqlExecutor, SqlValue } from './driver';

function executor(db: SQLite.SQLiteDatabase): SqlExecutor {
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params: SqlValue[] = []) => void (await db.runAsync(sql, params)),
    all: <T>(sql: string, params: SqlValue[] = []) => db.getAllAsync<T>(sql, params),
    get: <T>(sql: string, params: SqlValue[] = []) => db.getFirstAsync<T>(sql, params),
  };
}

export async function openExpoDriver(name = 'groundwork.db'): Promise<SqlDriver> {
  const db = await SQLite.openDatabaseAsync(name);
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const direct = executor(db);

  // All work goes through one promise chain, so a transaction never interleaves
  // with statements from another async task (expo-sqlite's withTransactionAsync
  // does not guarantee that on its own).
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    exec: (sql) => serial(() => direct.exec(sql)),
    run: (sql, params) => serial(() => direct.run(sql, params)),
    all: (sql, params) => serial(() => direct.all(sql, params)),
    get: (sql, params) => serial(() => direct.get(sql, params)),
    transaction: (task) =>
      serial(async () => {
        await direct.exec('BEGIN IMMEDIATE');
        try {
          await task(direct);
          await direct.exec('COMMIT');
        } catch (error) {
          await direct.exec('ROLLBACK');
          throw error;
        }
      }),
  };
}
